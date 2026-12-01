// AST -> 平文表記の変換テスト。KMSコアと変換器を _math_editor.html から抽出して実行する。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(__dirname, '..', 'templates', '_math_editor.html'), 'utf8');

function extract(startMarker, endMarker) {
  const a = html.indexOf(startMarker);
  const b = html.indexOf(endMarker, a);
  if (a < 0 || b < 0) throw new Error('marker not found: ' + startMarker);
  return html.slice(a, b + endMarker.length);
}
// KMSコアは <script> 〜 </script> の塊ごと抽出（先頭の <script> タグを含める）
const coreStart = html.indexOf('<script>', html.indexOf('KMS CORE START') - 200);
const coreEnd = html.indexOf('</script>', html.indexOf('KMS CORE END'));
const coreJs = html.slice(coreStart + '<script>'.length, coreEnd);
// 変換器（IIFE）は window.MLGPlain を設定するので window を用意する
globalThis.window = globalThis;
eval(coreJs);
eval(extract('/* MLGPLAIN START */', '/* MLGPLAIN END */'));

const K = globalThis.KMS;
const { astToPlain } = globalThis.MLGPlain;

function feed(st, str, convert = true) {
  for (const ch of str) K.handleKey(st, ch);
  if (convert) K.handleKey(st, 'Enter');
  return st;
}
function fromKeys(str) { return feed(K.createState('middle'), str); }
function caseOf(name, st, expectText, expectErr) {
  const r = astToPlain(st.root);
  return { name, plain: r.text, errors: r.errors, warnings: r.warnings,
           expectText, expectErr: !!expectErr };
}
const cases = [];
// --- 変換成功ケース（キー入力の再現） ---
cases.push(caseOf('二次方程式', fromKeys('x^2+3x-4=0'), 'x²+3x-4=0'));
cases.push(caseOf('分数の読み', fromKeys('3ぶんの2'), '2/3'));
cases.push(caseOf('帯分数', fromKeys('1と3ぶんの2'), '1 2/3'));
cases.push(caseOf('根号', fromKeys('るーと2'), '√2'));
// 'るーと3+4' は '+' の時点で変換され、根号は '3' だけにかかる（Koto の正しい挙動）
cases.push(caseOf('根号は直後の項だけ', fromKeys('るーと3+4'), '√3+4'));
cases.push(caseOf('根号の中身は括弧', fromKeys('るーと(3+4)'), '√(3+4)'));
cases.push(caseOf('累乗の後置', fromKeys('xにじょう'), 'x²'));
cases.push(caseOf('スラッシュ分数', fromKeys('a/b'), 'a/b'));
cases.push(caseOf('括弧付き分数', fromKeys('(x+1)/(y+2)'), '(x+1)/(y+2)'));
// 'x^2/3' をそのまま打つと '/' は上付き枠の中の分数になる（Koto の挙動）。
// 平文では指数に分数を表せないため、これはエラーになるのが正しい。
// '(x²)/3' には、Space で上付き枠から出てから '/' を押す。
cases.push(caseOf('累乗を分子に（Spaceで枠を出る）', fromKeys('x^2 /3'), '(x²)/3'));
cases.push(caseOf('分数は直前の項だけ', fromKeys('2x/3'), '2x/3'));
// '8/3ぱい' は分母が [3, π] のグループになるため、平文では 8/(3π) と括弧で保護される。
// mathomml の再解析でも 8/(3π) として同じ構造になる。
cases.push(caseOf('円周率付き', fromKeys('8/3ぱい'), '8/(3π)'));
cases.push(caseOf('一次関数', fromKeys('y=ax^2'), 'y=ax²'));
{
  // 'さいん' は Enter で確定して sin(□) になり、カーソルは引数の欄へ。そこへ 'x' を打つ。
  const st = K.createState('middle');
  feed(st, 'さいん'); feed(st, 'x', false);
  cases.push(caseOf('sin関数', st, 'sin(x)')); // 引数の欄に x を入れた完成形
}
cases.push(caseOf('化学式', fromKeys('えいちつーおー'), 'H2O'));
// --- AST直接構築ケース ---
{
  const st = K.createState('middle');
  K.insertNode(st, K.FRAC(K.FRAC(K.G([K.NUM('2')]), K.G([K.NUM('3')])), K.G([K.NUM('4')])));
  cases.push(caseOf('入れ子分数（分子）', st, '(2/3)/4'));
}
{
  const st = K.createState('middle');
  K.insertNode(st, K.ROOT(K.FRAC(K.G([K.NUM('2')]), K.G([K.NUM('3')]))));
  cases.push(caseOf('根号の中の分数', st, '√(2/3)'));
}
{
  const st = K.createState('middle');
  K.insertNode(st, K.ROOT(K.SCRIPT(K.G([K.TXT('x')]), K.G([K.NUM('2')]))));
  cases.push(caseOf('根号の中の累乗', st, '√x²'));
}
{
  // 未入力の欄（□）が残っていると挿入はエラーになる。
  // □ は mathomml では演算子扱いで、□/□ は分数として組版されないため。
  const st = K.createState('middle');
  K.insertNode(st, K.FRAC(K.slotGroup(), K.slotGroup()));
  cases.push(caseOf('空の分数テンプレートは不可', st, null, true));
}
{
  const st = K.createState('middle');
  K.insertNode(st, K.FRAC(K.slotGroup(), K.slotGroup(), { whole: K.NUM('1') }));
  cases.push(caseOf('帯分数テンプレート（未入力）は不可', st, null, true));
}
{
  const st = K.createState('middle');
  K.insertNode(st, K.FUNC('sin'));
  cases.push(caseOf('sin関数（引数未入力）は不可', st, null, true));
}
// --- 変換できない（警告・エラー）ケース ---
// 'x^2/3' をそのまま打つと指数の中に分数ができ、平文では表せない（エラーが正しい）
cases.push(caseOf('指数の中の分数は不可', fromKeys('x^2/3'), null, true));
cases.push(caseOf('3乗根は不可', fromKeys('3じょうこんるーと2'), null, true));
cases.push(caseOf('総和は不可', fromKeys('しぐま'), null, true));
cases.push(caseOf('積分は不可', fromKeys('いんてぐらる'), null, true));
cases.push(caseOf('極限は不可', fromKeys('りみっとxむげんだい'), null, true));
cases.push(caseOf('ベクトルは不可', fromKeys('べくとるAB'), null, true));
cases.push(caseOf('場合分けは不可', fromKeys('ばあいわけ'), null, true));
cases.push(caseOf('行列は不可', fromKeys('ぎょうれつ2x2'), null, true));
{
  const st = K.createState('middle');
  K.insertNode(st, K.SCRIPT(K.G([K.TXT('x')]), null, K.G([K.NUM('1')])));
  cases.push(caseOf('下付きは不可', st, null, true));
}
{
  const st = K.createState('middle');
  K.insertNode(st, K.SCRIPT(K.G([K.TXT('x')]), K.G([K.TXT('n')])));
  cases.push(caseOf('指数が文字は不可', st, null, true));
}
{
  const st = K.createState('middle');
  K.insertNode(st, K.PAREN(K.G([K.NUM('5')]), 'vbar'));
  cases.push(caseOf('絶対値の縦棒は不可', st, null, true));
}
{
  const st = K.createState('middle');
  K.insertNode(st, K.PAREN(K.G([K.NUM('5')]), 'square'));
  cases.push(caseOf('角括弧は不可', st, null, true));
}
cases.push(caseOf('不等号≤は不可', fromKeys('いか'), null, true));

let fail = 0;
for (const c of cases) {
  let ok = true;
  if (c.expectErr) {
    if (!c.errors.length) { ok = false; console.log('FAIL', c.name, '-> expected errors, got none. plain=', JSON.stringify(c.plain)); }
  } else {
    if (c.plain !== c.expectText) { ok = false; console.log('FAIL', c.name, '-> plain', JSON.stringify(c.plain), 'expected', JSON.stringify(c.expectText), 'errors=', c.errors); }
    if (c.errors.length) { ok = false; console.log('FAIL', c.name, '-> unexpected errors', c.errors); }
  }
  if (!ok) fail++;
}
const outPath = path.join(__dirname, 'plain-results.json');
fs.writeFileSync(outPath, JSON.stringify(cases, null, 2), 'utf8');
console.log(`cases=${cases.length} fail=${fail} -> ${outPath}`);
process.exit(fail ? 1 : 0);
