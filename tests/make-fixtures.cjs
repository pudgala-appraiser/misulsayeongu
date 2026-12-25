/* 시험 파일(fixtures/)을 만든다: npm run fixtures
   문장은 모두 지어낸 것이다. 실제 투고 원고는 넣지 않는다.
   hwpx는 검사 도구가 읽는 부분(mimetype, Contents/section*.xml)만 갖춘 최소 구조라 한글에서 여는 용도가 아니다. */
const fs = require('node:fs'), path = require('node:path');
const JSZip = require('../lib/jszip.min.js');
const OUT = path.join(__dirname, 'fixtures');
const DATE = new Date(Date.UTC(2026, 0, 1));   // 다시 만들어도 같은 파일이 나오게 날짜를 고정한다
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

/* ── txt ── */
const TXT = [
  '지어낸 시험 원고',
  '',                                                          // 빈 줄도 행 번호에는 센다
  '토기\u2027도기와 \u2F20人의 그림 <가상도>를 본다.',             // 3행: 가운뎃점, 강희부수, 꺾쇠
  '유의 수준은 p<0.05이고 a>b이다.',                             // 4행: 고치면 안 되는 부등호
  '일본어 서지 アジア\u30FB美術을 인용한다.',                      // 5행: 직접 확인
  '\u2022 弥勒 삼존',                                           // 6행: 업체 전달 두 종
].join('\r\n') + '\r\n';

/* ── docx ── */
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const wp = (...runs) => `<w:p>${runs.map(t => `<w:r><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`).join('')}</w:p>`;
const DOCX = {
  '[Content_Types].xml': `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/><Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/></Types>`,
  '_rels/.rels': `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  'word/_rels/document.xml.rels': `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/></Relationships>`,
  'word/document.xml': `${XML}<w:document ${W}><w:body>`
    + wp('서화\u318D공예를 다룬 <', '<가상 화첩>', '> 이야기다.')      // << >>가 서식 경계로 나뉜 경우
    + wp('')                                                       // 빈 문단은 세지 않는다
    + wp('무착(Asan\u00B7ga)의 글과 a>b를 본다.')
    + '<w:sectPr/></w:body></w:document>',
  'word/footnotes.xml': `${XML}<w:footnotes ${W}><w:footnote w:id="1">${wp('\uFF62지어낸 글\uFF63, 『가상학보』 1.')}</w:footnote></w:footnotes>`,
  'word/comments.xml': `${XML}<w:comments ${W}><w:comment w:id="0" w:author="간사">${wp('메모\u2027글')}</w:comment></w:comments>`,
};

/* ── hwpx ── */
const NS = 'xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph"';
const LS = '<hp:linesegarray><hp:lineseg textpos="0" vertpos="0"/></hp:linesegarray>';
const hrun = inner => `<hp:run charPrIDRef="0">${inner}</hp:run>`;
const ht = t => `<hp:t>${esc(t)}</hp:t>`;
const hp = (...runs) => `<hp:p>${runs.map(hrun).join('')}${LS}</hp:p>`;
const sec = (...ps) => `${XML}<hs:sec ${NS}>${ps.join('')}</hs:sec>`;
const HWPX = {
  'Contents/section0.xml': sec(
    hp(ht('회화\u2219조각을 다룬다.')                                                  // 글자 수가 그대로인 수정
      + `<hp:ctrl><hp:fieldBegin type="MEMO"><hp:subList>${hp(ht('메모\u2027글 \uFFFD'))}</hp:subList></hp:fieldBegin></hp:ctrl>`),
    hp(ht('\u{F0854}가상집\u{F0855}에 실렸다.')                                        // 글자 수가 달라지는 수정
      + `<hp:ctrl><hp:footNote number="1"><hp:subList>${hp(ht('\u1107\u116E\u11AF\u1100\u116E\u11A8\u1109\u1161 앞의 글.'))}</hp:subList></hp:footNote></hp:ctrl>`),
    hp(`<hp:tbl><hp:tr><hp:tc><hp:subList>${hp(ht('\u226A가상첩\u226B'))}</hp:subList></hp:tc></hp:tr></hp:tbl>`),
    hp(ht('깨진 \uFFFD 글자와 p<0.05를 본다.')),
  ),
  'Contents/section2.xml': sec(hp(ht('둘째 구역의 畫와 ㅎ.'))),
  'Contents/section10.xml': sec(hp(ht('마지막 구역 \u2F00.'))),                        // 이름순이면 section2보다 앞선다
};

async function pack(name, files, mimetype) {
  const zip = new JSZip(), opt = {date: DATE, createFolders: false};
  if (mimetype) zip.file('mimetype', mimetype, {...opt, compression: 'STORE'});
  for (const [k, v] of Object.entries(files)) zip.file(k, v, opt);
  fs.writeFileSync(path.join(OUT, name), await zip.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'}));
}
(async () => {
  fs.mkdirSync(OUT, {recursive: true});
  fs.writeFileSync(path.join(OUT, 'sample.txt'), TXT);
  await pack('sample.docx', DOCX);
  await pack('sample.hwpx', HWPX, 'application/hwp+zip');
})();
