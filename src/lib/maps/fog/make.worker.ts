/** Makes the pictures of a view beside the page (plan 20261225_plan_map_fog.md, [ARCH-8]) */
import { answerCalls } from '../../crypto/workerCalls';
import { browserCodec } from './codec';
import { makeFiles } from './make';
import { parseMakeInput } from './makeWire';

const codec = browserCodec();

answerCalls(async (body) => {
  const input = parseMakeInput(body);
  if (!input) throw new Error('unknown fog call');
  return makeFiles(input, codec);
});
