"""把 ref_cases.json 里的固定用例精确注入 HTML，避免手抄 9 位小数时出错。

用法：uv run --no-project python tools/sync_fixtures.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
HTML = HERE.parent / "降本增笑计算器.html"
START = "  /* FIXTURES-START */"
END = "  /* FIXTURES-END */"


def js_val(v):
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float):
        if v == int(v):
            return str(int(v))
        return repr(round(v, 9))
    return json.dumps(v, ensure_ascii=False)


def js_obj(d):
    return "{ " + ", ".join(f"{k}: {js_val(v)}" for k, v in d.items()) + " }"


def main():
    ref = json.loads((HERE / "ref_cases.json").read_text(encoding="utf-8"))
    html = HTML.read_text(encoding="utf-8")

    items = []
    for f in ref["fixtures"]:
        items.append(
            "    {\n      name: %s,\n      params: %s,\n      expected: %s\n    }"
            % (json.dumps(f["name"], ensure_ascii=False), js_obj(f["params"]), js_obj(f["expected"]))
        )

    block = (
        START + "\n  /* 由 tools/sync_fixtures.py 从 ref_cases.json 生成，勿手改 */\n"
        "  var FIXTURES = [\n" + ",\n".join(items) + "\n  ];\n" + END
    )

    i0 = html.index(START)
    i1 = html.index(END) + len(END)
    out = html[:i0] + block + html[i1:]
    HTML.write_text(out, encoding="utf-8")
    print(f"injected {len(items)} fixtures, html={len(out)} chars")


if __name__ == "__main__":
    main()
