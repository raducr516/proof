# toolshed

A small JSON API for the tool shed we share in the neighbourhood: which tools there are and who has them.

```
PORT=3000 DATA_FILE=toolshed.json node server.js
```

| Request | Body | Answer |
| --- | --- | --- |
| `GET /tools` | | all tools; `?status=on-loan`, `held` or `available` for only those |
| `POST /tools` | `{"name": "Ladder"}` | 201 and the new tool |
| `GET /tools/:id` | | one tool |
| `POST /tools/:id/checkout` | `{"member": "Ioana", "date": "2026-05-01", "days": 7}` | the tool, now on loan; `days` is 1 to 30, 14 if left out |
| `POST /tools/:id/return` | `{"date": "2026-05-10"}` | the tool, back in the shed, with `lateDays` |
| `GET /tools/:id/holds` | | `{"waiting": ["Marc", "Ana"]}` |
| `POST /tools/:id/holds` | `{"member": "Marc"}` | 201 and `{"position": 1}` |
| `DELETE /tools/:id/holds/:member` | | 204 |
| `GET /overdue?date=2026-05-10` | | tools that were due before that day |

A tool looks like `{"id": 1, "name": "Ladder", "loan": {"member": "Ioana", "date": "2026-05-01", "due": "2026-05-08"}, "status": "on-loan"}`, with `"loan": null` when it is in the shed. A returned tool is held for the first person waiting. Nobody can have more than two tools at a time. Errors look like `{"error": "tool not found"}`.

Everything is kept in the file named by `DATA_FILE`; `data/example.json` shows what one looks like. Run the tests with `npm test`.
