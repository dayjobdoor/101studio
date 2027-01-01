// Readings of Japanese text from the Mac's own tokenizer (CFStringTokenizer), called through osascript. Used to count morae
// and find rhymes, kanji included.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "./programs.ts";

const SCRIPT = `ObjC.import('Foundation');ObjC.import('CoreFoundation');
ObjC.bindFunction('CFStringTokenizerCopyCurrentTokenAttribute',['id',['void *','unsigned long']]);
function run(argv){
 const text=ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError($(argv[0]),4,null)),out=[];
 for(const line of JSON.parse(text)){
  const s=$(line),t=$.CFStringTokenizerCreate(null,s,$.CFRangeMake(0,s.length),0,$.CFLocaleCreate(null,$('ja_JP'))),words=[];
  let n=0;
  while($.CFStringTokenizerAdvanceToNextToken(t)>0&&n++<400){
   const range=$.CFStringTokenizerGetCurrentTokenRange(t);let latin='';
   try{latin=ObjC.unwrap($.CFStringTokenizerCopyCurrentTokenAttribute(t,65536))||''}catch(e){}
   const kana=$.NSMutableString.stringWithString(latin);
   kana.applyTransformReverseRangeUpdatedRange($('Latin-Hiragana'),false,$.NSMakeRange(0,kana.length),null);
   words.push([line.substr(Number(range.location),Number(range.length)),ObjC.unwrap(kana)]);
  }
  out.push(words);
 }
 return JSON.stringify(out);
}`;

/** Each line's words with their readings in hiragana, in order; punctuation and spaces are left out. */
export async function readJapanese(lines: readonly string[]): Promise<{ word: string; kana: string }[][]> {
	if (lines.length === 0) return [];
	const folder = await mkdtemp(join(tmpdir(), "101-words-"));
	try {
		const [script, words] = [join(folder, "read.js"), join(folder, "lines.json")];
		await writeFile(script, SCRIPT);
		await writeFile(words, JSON.stringify(lines));
		const { stdout } = await run("/usr/bin/osascript", ["-l", "JavaScript", script, words], { timeoutMs: 60_000 })
			.done;
		return (JSON.parse(stdout) as [string, string][][]).map((line) => line.map(([word, kana]) => ({ word, kana })));
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
}
