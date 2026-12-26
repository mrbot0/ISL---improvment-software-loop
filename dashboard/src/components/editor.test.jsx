import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

vi.mock('../api.js', () => ({ api: { savePreferences: vi.fn(async () => ({})) } }));

import CodeEditor from './CodeEditor.jsx';
import { findAll, indent, newLine, outdent, toggleComment, unitOf } from './editing.js';
import { colourLines, commentMark, kindOf, mark } from './highlight.js';

afterEach(cleanup);

const applied = (text, e) => (e ? text.slice(0, e.from) + e.text + text.slice(e.to) : text);
const joined = (lines) => lines.map((l) => l.map((t) => t.v).join('')).join('\n');
const kinds = (text, path) => colourLines(text, path).map((l) => l.filter((t) => t.t !== 'plain').map((t) => `${t.t}:${t.v}`));

it('colours a whole file without losing a character, and carries comments and texts over many lines', () => {
  const js = '/* one\n two */ const a = `x\n${1}`; // end\nreturn "it\'s" + 3;';
  expect(joined(colourLines(js, 'a.js'))).toBe(js);
  expect(kinds(js, 'a.js')).toEqual([
    ['comment:/* one'],
    ['comment: two */', 'keyword:const', 'string:`x'],
    ['string:${1}`', 'comment:// end'],
    ['keyword:return', 'string:"it\'s"', 'number:3'],
  ]);
  const py = 'def f():\n  """a\n  b"""\n  return 1  # so\nx = a // b';
  expect(joined(colourLines(py, 'f.py'))).toBe(py);
  expect(kinds(py, 'f.py')[4]).toEqual([]); // not a comment, in this language
  const odd = "it's # not \" closed\n'";
  for (const name of ['a.js', 'a.py', 'a.sql', 'a.html', 'a.css', 'a.md', 'Dockerfile', '']) expect(joined(colourLines(odd, name))).toBe(odd);
  expect(kinds('a: it is "so"', 'a.md')).toEqual([[]]);
});

it('knows how a line becomes a comment in each kind of file', () => {
  expect([kindOf('src/Dockerfile.dev'), kindOf('a/b.TEST.JS'), kindOf('.env')]).toEqual(['dev', 'js', 'env']);
  expect(['a.py', 'a.ts', 'a.sql', 'a.json', 'a.html'].map(commentMark)).toEqual(['# ', '// ', '-- ', null, null]);
});

it('marks what was found inside the colours', () => {
  const [line] = colourLines('const abc = 1', 'a.js');
  const out = mark(line, [{ from: 3, to: 8, now: true }]);
  expect(out.map((t) => t.v).join('')).toBe('const abc = 1');
  expect(out.filter((t) => t.hit === 'now').map((t) => t.v).join('')).toBe('st ab');
});

it('indents with what the file already uses', () => {
  expect([unitOf('a\n\tb\n\tc'), unitOf('a:\n    b\n    c\nd:\n    e'), unitOf('x')]).toEqual(['\t', '    ', '  ']);
  expect(applied('ab', indent('ab', 1, 1))).toBe('a  b');
  const two = 'a\nb\nc';
  const e = indent(two, 0, 3);
  expect(applied(two, e)).toBe('  a\n  b\nc');
  expect([e.start, e.end]).toEqual([2, 7]);
  expect(applied('  a\n b\nc', outdent('  a\n b\nc', 0, 6))).toBe('a\nb\nc');
  expect(outdent('a', 0, 0)).toBeNull();
});

it('starts a new line where the code goes on', () => {
  expect(newLine('abc', 3, 3)).toBeNull();
  expect(applied('  abc', newLine('  abc', 5, 5))).toBe('  abc\n  ');
  const e = newLine('if (a) {}', 8, 8);
  expect(applied('if (a) {}', e)).toBe('if (a) {\n  \n}');
  expect(e.start).toBe(11);
});

it('turns lines into comments and back', () => {
  const code = '  a\n\n    b';
  const off = applied(code, toggleComment(code, 0, code.length, '// '));
  expect(off).toBe('  // a\n\n  //   b');
  expect(applied(off, toggleComment(off, 0, off.length, '// '))).toBe(code);
  expect(toggleComment('a', 0, 0, null)).toBeNull();
});

it('finds a text, with or without capital letters', () => {
  expect(findAll('aXa ax', 'ax')).toEqual([0, 4]);
  expect(findAll('aXa ax', 'ax', { exact: true })).toEqual([4]);
  expect(findAll('İ ax', 'AX')).toEqual([]); // a letter that changes length: places would be wrong, so only as written
  expect(findAll('aaaa', 'a', { most: 2 })).toHaveLength(2);
});

it('writes, indents, finds and replaces in the page', async () => {
  const onChange = vi.fn();
  const { container } = render(<CodeEditor value={'one\ntwo\none'} path="a.js" onChange={onChange} label="Text of a.js" />);
  const box = screen.getByLabelText('Text of a.js');
  box.setSelectionRange(0, 0);
  fireEvent.keyDown(box, { key: 'Tab' });
  expect(onChange).toHaveBeenLastCalledWith('  one\ntwo\none');
  fireEvent.keyDown(box, { key: 'f', ctrlKey: true });
  fireEvent.change(screen.getByLabelText('Text to find'), { target: { value: 'ONE' } });
  expect(screen.getByRole('status').textContent).toBe('1 of 2');
  fireEvent.click(screen.getByLabelText('The next one'));
  expect(screen.getByRole('status').textContent).toBe('2 of 2');
  fireEvent.change(screen.getByLabelText('Put this instead'), { target: { value: 'six' } });
  fireEvent.click(screen.getByText('Replace'));
  expect(onChange).toHaveBeenLastCalledWith('  one\ntwo\nsix');
  fireEvent.change(screen.getByLabelText('Text to find'), { target: { value: 'o' } });
  fireEvent.click(screen.getByText('Replace all'));
  expect(onChange).toHaveBeenLastCalledWith('  sixne\ntwsix\nsix');
  expect(await axe(container, { rules: { 'color-contrast': { enabled: false } } })).toHaveNoViolations();
});

it('can be searched but not changed when it is only to read', () => {
  render(<CodeEditor value="abc" path="a.js" readOnly />);
  const box = screen.getByLabelText('Text of the file');
  expect(fireEvent.keyDown(box, { key: 'Tab' })).toBe(true); // moves on, there is nothing to indent
  fireEvent.click(screen.getByText('Find'));
  expect(screen.queryByText('Replace')).toBeNull();
});
