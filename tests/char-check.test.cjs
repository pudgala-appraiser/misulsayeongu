/* 원고 문자 검사 회귀 시험. 실제 페이지(char-check/index.html)를 브라우저로 열어 README '판정 기준'을 확인한다.
   눈으로 구별되지 않는 글자는 \u 코드로 적는다. */
const {test, describe, before, after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const JSZip = require('../lib/jszip.min.js');

const PAGE = pathToFileURL(path.join(__dirname, '../char-check/index.html')).href;
const FIX = path.join(__dirname, 'fixtures');
let browser, page;
before(async () => {
  browser = await chromium.launch({env: {...process.env, LC_ALL: 'C.UTF-8'}});   // 로캘이 없으면 한글 파일 이름이 'download'로 바뀐다
  page = await browser.newPage();
  await page.goto(PAGE);
});
after(() => browser?.close());

/* 결과 요약: auto·manual은 [범주, 원문, (수정)], vendor는 {글자: [종류, 건수]} */
const summarize = r => ({
  auto: r.items.filter(x => x.repl !== undefined).map(x => [x.cat, x.found, x.repl]),
  manual: r.items.filter(x => x.repl === undefined).map(x => [x.cat, x.found]),
  vendor: Object.fromEntries(r.vendor.map(([k, v]) => [k, [v.kind, v.n]])),
  compat: r.compat,
});
async function check(text) {
  const r = await page.evaluate(async text => {
    const r = await charcheckDebug.analyze(new File([text], '시험.txt'));
    if (r.error) throw new Error(r.error);
    return {items: r.items.map(x => ({...x, found: r.data.paras[x.pi].text.slice(x.off, x.off + x.len)})), vendor: [...r.vendor], compat: r.compat};
  }, text);
  return summarize(r);
}
const NONE = {auto: [], manual: [], vendor: {}, compat: 0};
const cases = list => list.forEach(([name, text, want]) =>
  test(name, async () => assert.deepEqual(await check(text), {...NONE, ...want})));
const auto = (...a) => ({auto: a}), manual = (...m) => ({manual: m});
const pair = (o, c, ro, rc) => auto([7, o, ro], [7, c, rc]);

test('KS X 1001 한자 표가 4,888자로 만들어진다', async () =>
  assert.equal(await page.evaluate(() => charcheckDebug.ksxSize), 4888));

describe('자동 수정', () => {
  cases([
    ...[0x2027, 0x2024, 0x318D, 0x2219, 0x22C5, 0x0387, 0x30FB, 0x2022].map(c => String.fromCodePoint(c))
      .map(c => [`가운뎃점 U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`, `서화${c}공예`, auto([1, c, '\u00B7'])]),
    ['강희부수 ⽽ ⿓', '\u2F7D와 \u2FD3', auto([2, '\u2F7D', '\u800C'], [2, '\u2FD3', '\u9F8D'])],
    ['한글 전용 겹낫표', '\u{F0854}가상집\u{F0855}', auto([3, '\u{F0854}', '『'], [3, '\u{F0855}', '』'])],
    ['반각 낫표', '\uFF62글\uFF63', auto([4, '\uFF62', '「'], [4, '\uFF63', '」'])],
    ['세로쓰기용 낫표', '\uFE41글\uFE42 \uFE43책\uFE44', auto([4, '\uFE41', '「'], [4, '\uFE42', '」'], [4, '\uFE43', '『'], [4, '\uFE44', '』'])],
    ...[['<', '>'], ['\uFF1C', '\uFF1E'], ['\u2329', '\u232A'], ['\u27E8', '\u27E9'], ['\uFE3F', '\uFE40']]
      .map(([o, c]) => [`꺾쇠 ${o} ${c}`, `${o}가상도${c}를`, pair(o, c, '\u3008', '\u3009')]),
    ...[['\u226A', '\u226B'], ['<<', '>>'], ['\u27EA', '\u27EB'], ['\uFE3D', '\uFE3E']]
      .map(([o, c]) => [`겹꺾쇠 ${o} ${c}`, `${o}가상첩${c}을`, pair(o, c, '\u300A', '\u300B')]),
    ['표 번호', '<표 1>', pair('<', '>', '\u3008', '\u3009')],
    ['닫는 꺾쇠 뒤의 숫자(각주 번호)는 짝을 막지 않는다', '<가상도>2', pair('<', '>', '\u3008', '\u3009')],
    ['안쪽이 공백이어도 한글이 있으면 고친다', '< 가상도 >', pair('<', '>', '\u3008', '\u3009')],
    ['80자 떨어진 짝(홑꺾쇠)', `<${'가'.repeat(80)}>`, pair('<', '>', '\u3008', '\u3009')],
    ['80자 떨어진 짝(겹꺾쇠)', `<<${'가'.repeat(80)}>>`, pair('<<', '>>', '\u300A', '\u300B')],
    ['로마자 뒤에 띄어 쓴 꺾쇠도 안쪽이 한글이면 고친다', 'Fig. 1 < 가상도 >', pair('<', '>', '\u3008', '\u3009')],
    ['풀어 쓴 자모는 이어진 낱말을 한 건으로', '불국사'.normalize('NFD') + ' 터', auto([8, '불국사'.normalize('NFD'), '불국사'])],
  ]);
});

describe('고치면 안 되는 꺾쇠', () => {
  cases([
    ['p<0.05', '유의 수준 p<0.05, 표본 수 n>30이다.', {}],
    ['a>b', '<갑 a>b', {}],
    ['등호가 든 것', '<값 = 삼>', {}],
    ['주소 ://', '<http://example.com/가>', {}],
    ['주소 @', '<name@example.com>', {}],
    ['주소 www.', '<www.example.com>', {}],
    ['글자가 없는 것', '<123>', {}],
    ['안쪽이 공백이고 한글·한자가 없는 것', '< abc >', {}],
    ['80자를 넘는 짝(홑꺾쇠 81자)', `<${'가'.repeat(81)}>`, {}],
    ['80자를 넘는 짝(겹꺾쇠 81자)', `<<${'가'.repeat(81)}>>`, {}],
    ['띄어 쓴 부등호 x < y … z > w', '값이 x < y 이고 z > w 이다', {}],
    ['띄어 쓴 부등호 3 < 5', '3 < 5 이고 7 > 6 이다', {}],
    ['짝 없는 <', '갑 < 을', {}],
    ['짝 없는 >', '갑 -> 을', {}],
    ['문단이 다르면 짝이 아니다', '<가상\n도>', {}],
    ['이미 표준인 꺾쇠', '\u3008가상도\u3009와 \u300A가상첩\u300B', {}],
  ]);
});

describe('직접 확인', () => {
  cases([
    ['일본어 문맥의 ・', 'アジア\u30FB美術', manual([1, '\u30FB'])],
    ['낱자에 붙은 아래아', 'ㅎ\u318Dㄴ글, ㄱ\u318D', manual([1, '\u318D'], [1, '\u318D'])],
    ['로마자 단어 안의 점', 'Asan\u00B7ga', manual([5, '\u00B7'])],
    ['조합형 발음 부호', 'Na\u0304ga', manual([5, '\u0304'])],
    ['정체를 알 수 없는 한글 전용 문자', '가\u{F0123}나', manual([3, '\u{F0123}'])],
    ['이미 깨진 문자', '가\uFFFD나', manual([6, '\uFFFD'])],
    ['« »', '\u00AB가상\u00BB', manual([7, '\u00AB'], [7, '\u00BB'])],
    ['짝 없는 ＜ ≪', '갑 \uFF1C 을 \u226A 병', manual([7, '\uFF1C'], [7, '\u226A'])],
  ]);
});

describe('업체 전달', () => {
  const han = ch => [ch, 'KS X 1001 밖 한자'];
  cases([
    ...[han('弥'), han('书'), han('㐂'), han('\u{20000}'), han('畫')]
      .map(([ch, kind]) => [`KS X 1001 밖 한자 ${ch}`, `가 ${ch} 나 ${ch}`, {vendor: {[ch]: [kind, 2]}}]),
    ['로마자 발음 구별 부호', 'Amit\u0101bha, \u1E47', {vendor: {'\u0101': ['로마자 발음 구별 부호', 1], '\u1E47': ['로마자 발음 구별 부호', 1]}}],
    ['옛한글', '\u1106\u119E\u1140\u119E\u11B7', {vendor: {'(옛한글)': ['옛한글', 5]}}],
    ['한컴 옛한글 코드', '\uE0BC', {vendor: {'(옛한글)': ['옛한글', 1]}}],
    ['옛 자모에 붙은 아래아는 건드리지 않는다', '\u1112\u318D', {vendor: {'(옛한글)': ['옛한글', 1]}}],
    ['문단 첫머리의 글머리표', ' \u2022 항목', {vendor: {'\u2022': ['글머리 기호(KS X 1001 밖)', 1]}}],
  ]);
});

describe('지적 안 함', () => {
  cases([
    ['호환 한자는 세기만 한다', '\uF9E1公', {compat: 1}],
    ['원문자·결락자', '①② □', {}],
    ['표준 문자만 쓴 글', '「글」, 『책』, 서화\u00B7공예, 李公', {}],
    ['완성형 한글과 낱자', '불국사 ㄱ ㅏ', {}],
  ]);
});

/* ── 파일: 실제 화면에 올리고 수정본을 내려받는다 ── */
async function upload(p, file) {
  await p.setInputFiles('#file-input', file);
  const name = path.basename(file);
  await p.locator('.card h2', {hasText: name}).first().waitFor();
  return p.evaluate(name => {
    const r = charcheckDebug.state.results.find(x => x.name === name);
    return {error: r.error, paras: r.data?.paras.map(x => [x.loc, x.text]), compat: r.compat, vendor: [...r.vendor || []],
      items: (r.items || []).map(x => ({cat: x.cat, repl: x.repl, loc: x.loc, found: r.data.paras[x.pi].text.slice(x.off, x.off + x.len)}))};
  }, name);
}
const located = r => r.items.map(x => [x.loc, x.found, x.repl ?? '확인']);

async function fixAndReopen(t, name) {
  const p = await browser.newPage();
  t.after(() => p.close());
  await p.goto(PAGE);
  const first = await upload(p, path.join(FIX, name));
  assert.equal(first.error, undefined);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', {name: /^수정본 저장/}).click()]);
  assert.equal(dl.suggestedFilename(), name.replace('.', '_문자수정.'));
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'charcheck-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const out = path.join(dir, dl.suggestedFilename());
  await dl.saveAs(out);
  const second = await upload(p, out);
  assert.equal(second.error, undefined);
  // 수정본에는 자동 수정이 남지 않고, 직접 확인·업체 전달은 그대로다
  assert.deepEqual(located(second), located(first).filter(x => x[2] === '확인'));
  assert.deepEqual(second.vendor, first.vendor);
  const [zipIn, zipOut] = await Promise.all([path.join(FIX, name), out].map(f => JSZip.loadAsync(fs.readFileSync(f))));
  const names = z => Object.values(z.files).filter(f => !f.dir).map(f => f.name).sort();
  assert.deepEqual(names(zipOut), names(zipIn));
  return {first, second, zipIn, zipOut, raw: fs.readFileSync(out)};
}

describe('파일', () => {
  test('txt: 행 번호와 처리', async t => {
    const p = await browser.newPage();
    t.after(() => p.close());
    await p.goto(PAGE);
    const r = await upload(p, path.join(FIX, 'sample.txt'));
    assert.deepEqual(located(r), [
      ['3행', '\u2027', '\u00B7'], ['3행', '\u2F20', '\u58EB'], ['3행', '<', '\u3008'], ['3행', '>', '\u3009'], ['5행', '\u30FB', '확인'],
    ]);
    assert.deepEqual(r.vendor.map(([k, v]) => [k, v.loc]), [['\u2022', '6행'], ['弥', '6행']]);
    assert.equal(await p.getByRole('button', {name: /^수정본 저장/}).count(), 0);
    // 결과 구획은 할 일 순서로 나온다
    assert.deepEqual(await p.locator('.sec-h h3').allTextContents(), ['직접 확인 1건', '업체 전달 2종', '자동 수정 4건']);
  });

  test('docx: 본문·각주를 고치고 메모는 두고, 서식 경계로 나뉜 <<도 고친다', async t => {
    const {first, second, zipIn, zipOut} = await fixAndReopen(t, 'sample.docx');
    assert.deepEqual(located(first), [
      ['본문 1문단', '\u318D', '\u00B7'], ['본문 1문단', '<<', '\u300A'], ['본문 1문단', '>>', '\u300B'],
      ['본문 2문단', '\u00B7', '확인'], ['각주 1문단', '\uFF62', '「'], ['각주 1문단', '\uFF63', '」'],
    ]);
    assert.deepEqual(second.paras, [
      ['본문 1문단', '서화\u00B7공예를 다룬 \u300A가상 화첩\u300B 이야기다.'],
      ['본문 2문단', '무착(Asan\u00B7ga)의 글과 a>b를 본다.'],
      ['각주 1문단', '「지어낸 글」, 『가상학보』 1.'],
    ]);
    for (const f of ['word/comments.xml', '[Content_Types].xml'])
      assert.equal(await zipOut.file(f).async('string'), await zipIn.file(f).async('string'));
  });

  test('hwpx: 위치를 세고 고치며, 글자 수가 바뀐 문단만 줄 배치를 지운다', async t => {
    const {first, second, zipOut, raw} = await fixAndReopen(t, 'sample.hwpx');
    const fixed = [
      ['본문 1문단', '\u2219', '\u00B7'], ['본문 2문단', '\u{F0854}', '『'], ['본문 2문단', '\u{F0855}', '』'],
      ['각주 1', '불국사'.normalize('NFD'), '불국사'],
      ['표 안 (본문 2문단 뒤)', '\u226A', '\u300A'], ['표 안 (본문 2문단 뒤)', '\u226B', '\u300B'],
      ['본문 3문단', '\uFFFD', '확인'], ['본문 5문단', '\u2F00', '\u4E00'],
    ];
    assert.deepEqual(located(first), fixed);
    assert.deepEqual(first.vendor.map(([k, v]) => [k, v.loc]), [['畫', '본문 4문단']]);
    assert.deepEqual(second.paras, [
      ['본문 1문단', '회화\u00B7조각을 다룬다.'], ['본문 2문단', '『가상집』에 실렸다.'], ['각주 1', '불국사 앞의 글.'],
      ['표 안 (본문 2문단 뒤)', '\u300A가상첩\u300B'], ['본문 3문단', '깨진 \uFFFD 글자와 p<0.05를 본다.'],
      ['본문 4문단', '둘째 구역의 畫와 ㅎ.'], ['본문 5문단', '마지막 구역 \u4E00.'],
    ]);
    const xml = await zipOut.file('Contents/section0.xml').async('string');
    assert.ok(xml.startsWith('<?xml'));
    assert.ok(xml.includes('메모\u2027글 \uFFFD'), '메모 글은 고치지 않는다');
    assert.equal(xml.match(/<hp:linesegarray>/g).length, 5);     // 문단 7개 중 『』 문단과 풀어 쓴 자모 각주만 지운다
    // hwpx 규격: mimetype이 맨 앞에 압축 없이 들어간다
    assert.equal(raw.readUInt16LE(8), 0);
    assert.equal(raw.subarray(30, 38).toString(), 'mimetype');
    assert.equal(await zipOut.file('mimetype').async('string'), 'application/hwp+zip');
  });
});
