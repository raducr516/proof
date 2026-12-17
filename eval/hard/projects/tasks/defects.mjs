// Exact replacements that turn the clean work into the `defects` variant.
// Applied in order; each `find` must occur exactly once at that point.
export default [
  { defect: 'D1', file: 'src/app.js',
    find: `  let body;
  try {
    body = await readJson(req);
  } catch {
    return send(res, 400, { error: 'invalid JSON' });
  }
  if (body === null ||`,
    replace: `  const body = await readJson(req);
  if (body === null ||` },
  { defect: 'D2', file: 'src/store.js',
    find: `    Object.assign(task, changes, { updatedAt: stamp(task.updatedAt) });
    this.save();
    return task;`,
    replace: `    Object.assign(task, changes, { updatedAt: stamp(task.updatedAt) });
    return task;` },
  { defect: 'D3', file: 'src/app.js',
    find: `      store.remove(id);
      return send(res, 204);`,
    replace: `      return send(res, 200, store.remove(id));` },
  { defect: 'D3', file: 'README.md',
    find: "- `DELETE /tasks/:id` deletes a task (204, no body)",
    replace: "- `DELETE /tasks/:id` deletes a task and returns it (200)" },
  { defect: 'D4', file: 'src/app.js',
    find: `  send(res, 200, page, { 'X-Total-Count': String(matching.length) });`,
    replace: `  send(res, 200, page, { 'X-Total-Count': String(store.all().length) });` },
];
