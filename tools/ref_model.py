"""独立参考实现（Python）— v2。

口径从 AGENTS.md 重新推导，不照抄 JS 结构：
- 综合所得 = 税后现金 + 个人公积金 + 单位公积金（双边归属个人）；
- 个税按月换算的综合所得税率表估算；
- 联动模式用「扩展区间的二分法」（JS 用分段解析解），两条不同算法应给出同一答案；
- 输出 ref_cases.json 供 tools/engine_check.mjs 对拍。
"""
import json
import random
from pathlib import Path

HERE = Path(__file__).resolve().parent
THRESHOLD = 5000.0
# 月度换算的综合所得适用税率表：上限、税率、速算扣除数
TAX = [
    (3000.0, 0.03, 0.0),
    (12000.0, 0.10, 210.0),
    (25000.0, 0.20, 1410.0),
    (35000.0, 0.25, 2660.0),
    (55000.0, 0.30, 4410.0),
    (80000.0, 0.35, 7160.0),
    (float("inf"), 0.45, 15160.0),
]


def clamp(v, lo, hi):
    if hi < lo:
        hi = lo
    if v < lo:
        return lo
    return hi if v > hi else v


def rate(p, key):
    return max(0.0, float(p[key])) / 100.0


def tax_of(taxable):
    if taxable <= 0:
        return 0.0
    for cap, r, sub in TAX:
        if taxable <= cap:
            return max(0.0, taxable * r - sub)
    return 0.0


def limits(p):
    si_floor = max(0.0, float(p["siFloor"]))
    hf_floor = max(0.0, float(p["hfFloor"]))
    si_cap = float(p["siCap"])
    hf_cap = float(p["hfCap"])
    si_cap = si_cap if si_cap > 0 else float("inf")
    hf_cap = hf_cap if hf_cap > 0 else float("inf")
    if si_cap < si_floor:
        si_cap = si_floor
    if hf_cap < hf_floor:
        hf_cap = hf_floor
    return si_floor, si_cap, hf_floor, hf_cap


def employee_side(gross, b_si, b_hf, p, e_hf, ded):
    """员工侧：个人缴费、个税、税后现金、综合所得（含双边公积金）。"""
    p_si = b_si * rate(p, "pSiRate")
    p_hf = b_hf * rate(p, "pHfRate")
    taxable = max(0.0, gross - p_si - p_hf - THRESHOLD - max(0.0, ded))
    tax = tax_of(taxable)
    cash = gross - p_si - p_hf - tax
    return {
        "pSi": p_si, "pHf": p_hf, "taxable": taxable, "tax": tax,
        "cash": cash, "comp": cash + p_hf + e_hf,
    }


def settle_at_cost(cost_target, b_si, b_hf, p, e_hf_rate, ded):
    """给定企业总成本与合规缴费基数，反推税前月薪并结算员工侧。"""
    e_si = b_si * rate(p, "eSiRate")
    e_hf = b_hf * e_hf_rate
    gross = cost_target - e_si - e_hf
    side = employee_side(gross, b_si, b_hf, p, e_hf, ded)
    out = {"gross": gross, "eSi": e_si, "eHf": e_hf, "cost": gross + e_si + e_hf}
    out.update(side)
    return out


def cost_at(s, p, e_hf_rate):
    si_floor, si_cap, hf_floor, hf_cap = limits(p)
    return s + clamp(s, si_floor, si_cap) * rate(p, "eSiRate") + clamp(s, hf_floor, hf_cap) * e_hf_rate


def solve_linked(cost0, p, e_hf_rate):
    """扩展区间二分法：允许解落在负数区间（工资不足以覆盖保底缴费）。"""
    si_floor, si_cap, hf_floor, hf_cap = limits(p)
    r1, r2 = rate(p, "eSiRate"), e_hf_rate
    floor_cost = si_floor * r1 + hf_floor * r2
    lo = min(-1.0, cost0 - floor_cost - 1.0)
    hi = max(0.0, cost0) + 1.0
    for _ in range(300):
        mid = (lo + hi) / 2.0
        if cost_at(mid, p, e_hf_rate) - cost0 >= 0:
            hi = mid
        else:
            lo = mid
    return (lo + hi) / 2.0


def compute(p):
    salary = max(0.0, float(p["salary"]))
    b_si0 = max(0.0, float(p["siBaseBefore"]))
    b_hf0 = max(0.0, float(p["hfBaseBefore"]))
    linked = bool(p.get("linked"))
    ded = float(p.get("deduction", 0) or 0)

    e_hf0 = b_hf0 * rate(p, "eHfRate")
    e_si0 = b_si0 * rate(p, "eSiRate")
    before = employee_side(salary, b_si0, b_hf0, p, e_hf0, ded)
    cost0 = salary + e_si0 + e_hf0

    si_floor, si_cap, hf_floor, hf_cap = limits(p)
    e_hf_after_rate = rate(p, "eHfRateAfter")

    if linked:
        s1 = solve_linked(cost0, p, e_hf_after_rate)
        b_si1 = clamp(s1, si_floor, si_cap)
        b_hf1 = clamp(s1, hf_floor, hf_cap)
    else:
        b_si1 = clamp(salary, si_floor, si_cap)
        b_hf1 = clamp(salary, hf_floor, hf_cap)

    after = settle_at_cost(cost0, b_si1, b_hf1, p, e_hf_after_rate, ded)

    p0 = before["pSi"] + before["pHf"]
    e0 = e_si0 + e_hf0
    p1 = after["pSi"] + after["pHf"]
    e1 = after["eSi"] + after["eHf"]

    return {
        "salary": salary,
        "bSi0": b_si0, "bHf0": b_hf0,
        "pSi0": before["pSi"], "pHf0": before["pHf"], "p0": p0,
        "eSi0": e_si0, "eHf0": e_hf0, "e0": e0,
        "cost0": cost0,
        "taxable0": before["taxable"], "tax0": before["tax"],
        "cash0": before["cash"], "comp0": before["comp"],
        "bSi1": b_si1, "bHf1": b_hf1,
        "pSi1": after["pSi"], "pHf1": after["pHf"], "p1": p1,
        "eSi1": after["eSi"], "eHf1": after["eHf"], "e1": e1,
        "s1": after["gross"], "cost1": after["cost"],
        "taxable1": after["taxable"], "tax1": after["tax"],
        "cash1": after["cash"], "comp1": after["comp"],
        "delta": salary - after["gross"],
        "deltaE": e1 - e0,
        "deltaP": p1 - p0,
        "lossCash": before["cash"] - after["cash"],
        "lossComp": before["comp"] - after["comp"],
        "taxSaving": before["tax"] - after["tax"],
        "hfGain": (after["pHf"] + after["eHf"]) - (before["pHf"] + e_hf0),
        "residual": after["cost"] - cost0,
    }


BASE = dict(
    salary=10000, siBaseBefore=5510, hfBaseBefore=6000,
    pSiRate=10.5, eSiRate=23.7, pHfRate=12, eHfRate=5, eHfRateAfter=5,
    siFloor=5510, siCap=27549, hfFloor=2300, hfCap=41538,
    linked=False, deduction=0,
)

FIXTURES = [
    ("F1 基准情形（无上下限 / 无个税）", dict(
        salary=10000, siBaseBefore=5000, hfBaseBefore=5000,
        pSiRate=10, eSiRate=20, pHfRate=12, eHfRate=5, eHfRateAfter=5,
        siFloor=0, siCap=0, hfFloor=0, hfCap=0, linked=False, deduction=0)),
    ("F2 触及社保上限 + 个税", dict(
        salary=40000, siBaseBefore=5510, hfBaseBefore=6000,
        pSiRate=10.5, eSiRate=23.7, pHfRate=12, eHfRate=5, eHfRateAfter=5,
        siFloor=5510, siCap=27549, hfFloor=2300, hfCap=41538, linked=False, deduction=2000)),
    ("F3 触及社保下限", dict(
        salary=3000, siBaseBefore=5510, hfBaseBefore=2300,
        pSiRate=10.5, eSiRate=23.7, pHfRate=12, eHfRate=5, eHfRateAfter=5,
        siFloor=5510, siCap=27549, hfFloor=2300, hfCap=41538, linked=False, deduction=0)),
    ("F4 联动模式（无上下限）", dict(
        salary=10000, siBaseBefore=5000, hfBaseBefore=5000,
        pSiRate=10, eSiRate=20, pHfRate=12, eHfRate=5, eHfRateAfter=5,
        siFloor=0, siCap=0, hfFloor=0, hfCap=0, linked=True, deduction=0)),
    ("F5 联动 + 社保封顶 + 单位公积金提至 12%", dict(
        salary=40000, siBaseBefore=5510, hfBaseBefore=6000,
        pSiRate=10.5, eSiRate=23.7, pHfRate=12, eHfRate=5, eHfRateAfter=12,
        siFloor=5510, siCap=27549, hfFloor=2300, hfCap=41538, linked=True, deduction=2000)),
    ("F6 高下限 + 低薪（解为负，应报不可行）", dict(
        salary=1000, siBaseBefore=1000, hfBaseBefore=1000,
        pSiRate=10.5, eSiRate=23.7, pHfRate=12, eHfRate=5, eHfRateAfter=5,
        siFloor=20000, siCap=40000, hfFloor=0, hfCap=0, linked=True, deduction=0)),
]

FIX_FIELDS = [
    "salary", "bSi0", "bHf0", "pSi0", "pHf0", "p0", "eSi0", "eHf0", "e0",
    "cost0", "taxable0", "tax0", "cash0", "comp0",
    "bSi1", "bHf1", "pSi1", "pHf1", "p1", "eSi1", "eHf1", "e1",
    "s1", "cost1", "taxable1", "tax1", "cash1", "comp1",
    "delta", "deltaE", "deltaP", "lossCash", "lossComp", "taxSaving", "hfGain",
]


def random_case(rng):
    salary = round(rng.choice([3000, 4500, 6000, 8000, 10000, 15000, 22000, 30000, 45000]) * rng.uniform(0.85, 1.15), 2)
    si_cap = rng.choice([0, 27549, 30000, 19875])
    si_floor = rng.choice([0, 3000, 4546, 5510])
    if si_cap and si_cap < si_floor:
        si_cap = si_floor * 3
    hf_cap = rng.choice([0, 41538, 30000, 20000])
    hf_floor = rng.choice([0, 1900, 2300, 2500])
    if hf_cap and hf_cap < hf_floor:
        hf_cap = hf_floor * 3
    # 合规前基数通常低于工资，偶尔接近或高于
    si_base = round(min(max(salary * rng.uniform(0.3, 1.0), si_floor or 1000), 40000), 2)
    hf_base = round(min(max(salary * rng.uniform(0.3, 1.0), hf_floor or 1000), 40000), 2)
    return dict(
        salary=round(salary, 2), siBaseBefore=si_base, hfBaseBefore=hf_base,
        pSiRate=round(rng.uniform(0, 11), 2), eSiRate=round(rng.uniform(0, 30), 2),
        pHfRate=rng.choice([5, 8, 10, 12]),
        eHfRate=rng.choice([5, 8, 10, 12]), eHfRateAfter=rng.choice([5, 8, 10, 12]),
        siFloor=si_floor, siCap=si_cap, hfFloor=hf_floor, hfCap=hf_cap,
        linked=rng.random() < 0.45, deduction=rng.choice([0, 0, 1000, 2000, 3000]),
    )


def main():
    out = {"fixtures": [], "random": [], "fields": FIX_FIELDS}
    for name, params in FIXTURES:
        r = compute(params)
        out["fixtures"].append({"name": name, "params": params,
                                "expected": {k: round(r[k], 9) for k in FIX_FIELDS}})

    rng = random.Random(20261126)
    for _ in range(700):
        p = random_case(rng)
        out["random"].append({"params": p, "expected": {k: v for k, v in compute(p).items()}})

    (HERE / "ref_cases.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")

    print("fixtures:")
    for f in out["fixtures"]:
        e = f["expected"]
        print(f"  {f['name']}\n    s1={e['s1']:.6f} d={e['delta']:.6f} lossCash={e['lossCash']:.6f} "
              f"lossComp={e['lossComp']:.6f} comp0={e['comp0']:.6f} comp1={e['comp1']:.6f} tax0={e['tax0']:.4f} tax1={e['tax1']:.4f}")
    print(f"random: {len(out['random'])} cases → {HERE / 'ref_cases.json'}")


if __name__ == "__main__":
    main()
