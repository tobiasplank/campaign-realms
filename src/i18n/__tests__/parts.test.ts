/**
 * Browsers load the texts part by part ([I18N-4], src/i18n/load.ts): a file
 * that reads an area of the dictionary (`dictionary.quests`) imports the part
 * that holds it, so the texts are there before the file runs. The type
 * checker finds the reads; their type alone can't tell that a part is missing.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { de } from '../de';
import { en } from '../en';

const ROOT = process.cwd();
const partNames = (folder: string) => readdirSync(join(ROOT, 'src/i18n', folder)).map((file) => file.replace(/\.ts$/, ''));

/** The part of every area, read from the files that hold the texts */
const partOf = new Map(
  partNames('en').flatMap((part) => [...readFileSync(join(ROOT, `src/i18n/en/${part}.ts`), 'utf8').matchAll(/^ {2}(\w+): /gm)].map((match): [string, string] => [match[1], part])),
);

/** Areas each module reads: `x.area`, `x['area']`, `{ area } = x` and the keys of `translate` */
function readAreas(): Map<string, Set<string>> {
  const config = ts.getParsedCommandLineOfConfigFile(join(ROOT, 'tsconfig.json'), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined });
  if (!config) throw new Error('No tsconfig.json');
  const files = config.fileNames.filter((file) => /\/src\/(components|lib)\/.*\.tsx?$/.test(file) && !file.includes('__tests__'));
  const program = ts.createProgram(files, config.options);
  const checker = program.getTypeChecker();
  const isDictionary = (node: ts.Node) => {
    const type = checker.getNonNullableType(checker.getTypeAtLocation(node));
    return type.getProperty('contentWizard') !== undefined && type.getProperty('encounters') !== undefined && type.getProperty('nav') !== undefined;
  };
  const found = new Map<string, Set<string>>();
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (!source) continue;
    const areas = new Set<string>();
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node) && partOf.has(node.name.text) && isDictionary(node.expression)) areas.add(node.name.text);
      else if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression) && isDictionary(node.expression)) areas.add(node.argumentExpression.text);
      else if (ts.isObjectBindingPattern(node) && isDictionary(node)) for (const element of node.elements) areas.add((element.propertyName ?? element.name).getText());
      else if (ts.isCallExpression(node) && node.expression.getText() === 'translate' && node.arguments.length > 1) {
        const key = /^['"`](\w+)\./.exec(node.arguments[1].getText())?.[1];
        if (key) areas.add(key);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    if (areas.size > 0) found.set(relative(ROOT, file), areas);
  }
  return found;
}

/** Mails and the helpers of API routes run on the server, which holds every text */
const serverOnly = (file: string) => /^src\/lib\/(mail\/|auth\/admin\.ts$|storage\/media\.ts$|\w+\/server\.ts$)/.test(file);

describe('parts of the dictionary', () => {
  it('hold every area once and in both languages', () => {
    expect([...partOf.keys()].sort()).toEqual(Object.keys(en).sort());
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
    expect(partNames('de')).toEqual(partNames('en'));
    expect(partNames('parts')).toEqual(partNames('en').filter((part) => part !== 'server'));
  });

  it('load themselves in both languages', () => {
    for (const part of partNames('parts')) {
      const source = readFileSync(join(ROOT, `src/i18n/parts/${part}.ts`), 'utf8');
      expect(source).toContain(`await loadPart('${part}', { en: () => import('../en/${part}'), de: () => import('../de/${part}') });`);
    }
  });

  it('are imported where their texts are read', () => {
    const areas = readAreas();
    expect(areas.size).toBeGreaterThan(200);
    const missing = [...areas].flatMap(([file, read]) => {
      const source = readFileSync(join(ROOT, file), 'utf8');
      if (serverOnly(file)) return [];
      return [...new Set([...read].map((area) => partOf.get(area)))].filter((part) => !source.includes(`/i18n/parts/${part}'`)).map((part) => `${file}: ${part}`);
    });
    expect(missing).toEqual([]);
  }, 60_000);
});
