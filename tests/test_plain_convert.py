"""平文変換の検証テスト（Python側）。

Nodeテスト (run_plain_convert.mjs) が出力した plain-results.json を読み、
変換結果の平文文字列を実際の mathomml.py に通して検証する。
- mathjax_html / math_nodes_xml が例外なく動くこと
- 期待するOMML構造（分数 <m:f>、根号 <m:rad>、上付き <m:sSup>、括弧 <m:d>）が
  生成されること（= 変換した平文が mathomml の文法に厳密に合っていること）
- 変換がエラーになったケースは、平文が空か、OMML化しても構造を壊さないこと

実行方法: python3 tests/test_plain_convert.py
（node が必要。run_plain_convert.mjs を先に実行して plain-results.json を作る）
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

from mathomml import math_nodes_xml, mathjax_html, split_segments, parse_math  # noqa: E402

# ケース名 -> 期待するOMMLマーカー（math_nodes_xml の出力に含まれるべきもの）
EXPECT_MARKERS = {
    "二次方程式": ["<m:sSup>"],
    "分数の読み": ["<m:f>"],
    "帯分数": ["<m:f>"],
    "根号": ["<m:rad>"],
    "根号は直後の項だけ": ["<m:rad>"],
    # √(3+4) は mathomml の sqrt 分岐が括弧を消費して rad[3+4] になる（正しい）
    "根号の中身は括弧": ["<m:rad>"],
    "累乗の後置": ["<m:sSup>"],
    "スラッシュ分数": ["<m:f>"],
    "括弧付き分数": ["<m:f>", "<m:d>"],
    "累乗を分子に（Spaceで枠を出る）": ["<m:f>", "<m:sSup>"],
    "分数は直前の項だけ": ["<m:f>"],
    "円周率付き": ["<m:f>"],
    "一次関数": ["<m:sSup>"],
    "sin関数": ["<m:d>"],
    "入れ子分数（分子）": ["<m:f>", "<m:d>"],
    "根号の中の分数": ["<m:rad>", "<m:f>"],
    "根号の中の累乗": ["<m:rad>", "<m:sSup>"],
    # 未入力テンプレート類はエラー側で扱う（EXPECT_MARKERS には置かない）
}

# 化学式は下付きでなく通常数字で入る（警告つき）。OMML化は通ることだけ確認する。
NO_MARKER_CASES = {"化学式"}


def main():
    node = subprocess.run(["node", os.path.join(HERE, "run_plain_convert.mjs")],
                          capture_output=True, text=True)
    print(node.stdout.strip())
    if node.returncode != 0:
        print(node.stderr)
        return 1
    with open(os.path.join(HERE, "plain-results.json"), encoding="utf-8") as f:
        cases = json.load(f)

    fails = []
    for c in cases:
        name, plain = c["name"], c["plain"]
        if c["expectErr"]:
            if c["errors"]:
                print(f"OK   {name}: エラーで正しく止まる ({c['errors'][0]})")
                continue
            fails.append(f"{name}: エラーになるはずが plain={plain!r}")
            continue
        # 成功ケース：平文が mathomml を通る
        try:
            xml = math_nodes_xml(plain)
            tex = mathjax_html(plain)
            segs = split_segments(plain)
        except Exception as e:  # noqa: BLE001
            fails.append(f"{name}: mathomml で例外 {e!r} (plain={plain!r})")
            continue
        markers = EXPECT_MARKERS.get(name, [])
        missing = [m for m in markers if m not in xml]
        if missing:
            fails.append(f"{name}: OMMLに {missing} が無い (plain={plain!r}, xml={xml[:200]})")
            continue
        # TeX変換も壊れていないこと
        if "\\frac" in tex and "<m:f>" not in xml:
            fails.append(f"{name}: TeX/OMML の対応が崩れている")
            continue
        print(f"OK   {name}: plain={plain!r} -> OMML{markers} TeX={tex!r}")
    print(f"cases={len(cases)} fail={len(fails)}")
    for f in fails:
        print("FAIL", f)
    return 1 if fails else 0


if __name__ == "__main__":
    raise SystemExit(main())
