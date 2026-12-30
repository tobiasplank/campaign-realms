import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { deviceFile, deviceSecret } from '../deviceSecret';

const [ONE, TWO] = ['a'.repeat(43), 'b'.repeat(43)];
let folder: string;
let file: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'realm-device-'));
  file = join(folder, 'inside', 'device.json');
});
afterEach(() => rm(folder, { recursive: true, force: true }));

it('keeps one secret for each server, for this user alone', async () => {
  const [here, there] = ['https://one.example', 'https://two.example'].map((origin) => deviceSecret(origin, file));
  expect(await here.read()).toBe('');
  await here.write(ONE);
  await there.write(TWO);
  expect([await here.read(), await there.read()]).toEqual([ONE, TWO]);
  if (process.platform !== 'win32') expect([(await stat(file)).mode & 0o777, (await stat(join(folder, 'inside'))).mode & 0o777]).toEqual([0o600, 0o700]);
  await here.write(null);
  expect([await here.read(), await there.read()]).toEqual(['', TWO]);
  await there.write(null);
  expect(await readdir(join(folder, 'inside'))).toEqual([]);
});

it('takes nothing it did not write itself', async () => {
  const device = deviceSecret('https://one.example', join(folder, 'device.json'));
  for (const text of ['', '[]', '{"v":2,"servers":{}}', `{"v":1,"servers":{"https://one.example":"short"}}`, `{"v":1,"more":1,"servers":{"https://one.example":"${ONE}"}}`]) {
    await writeFile(join(folder, 'device.json'), text);
    expect(await device.read()).toBe('');
  }
  await device.write(null);
  expect(await readFile(join(folder, 'device.json'), 'utf8')).toContain('more');
});

it('stands where each system keeps such files', () => {
  expect(deviceFile({}, '/home/mira')).toBe(join('/home/mira', '.config', 'campaign-realms', 'device.json'));
  expect(deviceFile({ XDG_CONFIG_HOME: '/cfg' }, '/home/mira')).toBe(join('/cfg', 'campaign-realms', 'device.json'));
});
