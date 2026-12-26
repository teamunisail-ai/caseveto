// Child process for one trusted Git snapshot. The adapter is identical on both sides.
import {pathToFileURL} from 'node:url';
import {walk} from './time.mjs';

process.once('message',async ({target,adapter,plans}) => {
  try {
    const revision = await import(pathToFileURL(target).href);
    const setup = adapter ? (await import(pathToFileURL(adapter).href)).default : mod => mod.default;
    const runs = [];
    for (const plan of plans) runs.push(await walk(setup(revision),plan));
    process.send({runs});
  } catch (e) { process.send({error:String(e?.message || e).slice(0,500)}); }
});
