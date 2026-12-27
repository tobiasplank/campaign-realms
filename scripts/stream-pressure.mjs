// @ts-check
/**
 * Lets a streamed answer go at the pace of its reader. Astro's writer
 * (`writeResponse`, astro/dist/core/app/node.js; the same in 7.5.3) does not
 * wait for the connection's `drain`. The build changes this one place: it
 * waits until the connection takes more, and a stream that failed for a
 * reader who is behind ends its connection at once. That is how
 * src/lib/realtime/eventStream.ts knows how far a reader is.
 *
 * The build stops when Astro's code no longer looks like this. If Astro waits
 * by itself then, remove this file.
 */

const FILE = /[\\/]astro[\\/]dist[\\/]core[\\/]app[\\/]node\.js$/;

const READER = 'const reader = body.getReader();';
const WRITE = 'destination.write(result.value);';

const WATCH = `${READER}
		reader.closed.catch(() => {
			if (destination.writableNeedDrain) destination.destroy();
		});`;

const WAIT = `if (!destination.write(result.value) && !destination.destroyed) {
				await new Promise((resolve) => {
					const go = () => {
						destination.off("drain", go);
						destination.off("close", go);
						resolve(undefined);
					};
					destination.on("drain", go);
					destination.on("close", go);
				});
			}`;

/**
 * Astro's code with the wait in it
 * @param {string} code
 */
export function withPressure(code) {
  for (const part of [READER, WRITE]) {
    if (code.split(part).length !== 2) throw new Error(`[stream-pressure] Astro's writeResponse changed: "${part}" is not there exactly once. Check scripts/stream-pressure.mjs.`);
  }
  return code.replace(READER, () => WATCH).replace(WRITE, () => WAIT);
}

/** @returns {import('astro').AstroIntegration} */
export default function streamPressure() {
  let changed = false;
  return {
    name: 'stream-pressure',
    hooks: {
      'astro:config:setup': ({ command, updateConfig }) => {
        if (command !== 'build') return;
        updateConfig({
          vite: {
            plugins: [
              {
                name: 'stream-pressure',
                transform(/** @type {string} */ code, /** @type {string} */ id) {
                  if (!FILE.test(id.split('?')[0])) return null;
                  changed = true;
                  return { code: withPressure(code), map: null };
                },
              },
            ],
          },
        });
      },
      'astro:build:done': () => {
        if (!changed) throw new Error('[stream-pressure] The server was built without astro/dist/core/app/node.js. Check scripts/stream-pressure.mjs.');
      },
    },
  };
}
