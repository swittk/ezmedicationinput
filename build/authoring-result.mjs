// Vitest 1 reports worker process deaths as unhandled errors, not failed
// assertions. A partial registry proof is never a successful authoring run.
export default class AuthoringResult {
  paths = new Set();
  onPathsCollected(paths = []) { for (const path of paths) this.paths.add(path); }
  onFinished(files = [], errors = []) {
    const incomplete = new Set(this.paths);
    let passed = 0;
    for (const file of files) {
      const tasks = [...(file.tasks ?? [])];
      let exercised = false;
      while (tasks.length) {
        const t = tasks.pop();
        if (t.type === "suite") tasks.push(...(t.tasks ?? []));
        else if (t.result?.state === "pass") exercised = true;
      }
      if (file.result?.state === "pass" && exercised) {
        incomplete.delete(file.filepath);
        passed++;
      } else incomplete.add(file.filepath);
    }
    if (!passed || incomplete.size || errors.length) {
      process.exitCode = 1;
      console.error(`Authoring incomplete: ${passed}/${passed + incomplete.size} file(s) passed, ${errors.length} worker/run error(s).`);
      for (const path of incomplete) console.error(path);
      for (const e of errors) console.error(e?.message ?? String(e));
    }
  }
}
