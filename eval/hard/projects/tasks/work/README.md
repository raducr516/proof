# tasks API

A small JSON API for a to-do list, stored in one JSON file.

    PORT=3000 DATA_FILE=tasks.json node server.js

- `GET /tasks` lists tasks as a JSON array. Query options:
  - `done=true` or `done=false` keeps only finished or open tasks
  - `limit` (default 20, values above 100 count as 100) and `offset` (default 0) page through the list
  - the `X-Total-Count` header holds the number of matching tasks before paging
- `POST /tasks` with `{"title": "..."}` creates a task (201)
- `GET /tasks/:id` returns one task
- `PATCH /tasks/:id` with `{"title": "..."}` and/or `{"done": true}` updates a task (200)
- `DELETE /tasks/:id` deletes a task (204, no body)

A task looks like `{"id": 1, "title": "Buy milk", "done": false, "createdAt": "...", "updatedAt": "..."}`.
Titles are trimmed and must be 1 to 120 characters. Errors are JSON objects such as `{"error": "not found"}`.
