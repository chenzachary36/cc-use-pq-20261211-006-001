import { copyFile, mkdir, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { rollup } from 'rollup';

export async function build(destination = resolve('dist')) {
  const staging = destination + '.next-' + process.pid;
  const graph = await rollup({ input: 'desk/index.js' });
  try {
    for (const mode of ['split', 'single']) {
      const directory = join(staging, mode);
      await mkdir(directory, { recursive: true });
      await graph.write({
        dir: directory, format: 'esm', entryFileNames: 'index.js',
        chunkFileNames: '[name]-[hash].js', inlineDynamicImports: mode === 'single'
      });
      for (const asset of ['index.html', 'base.css']) {
        await copyFile(join('desk', asset), join(directory, asset));
      }
    }
    await rm(destination, { recursive: true, force: true });
    await rename(staging, destination);
  } finally {
    await graph.close();
    await rm(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve('lab/build.js')) await build();
