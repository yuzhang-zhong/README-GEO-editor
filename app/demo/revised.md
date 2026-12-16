# tidyq

In today's fast-paced development landscape, tidyq is a robust, lightweight job queue for Node.js that seamlessly stores background jobs in a single SQLite file — no Redis, no servers, no hassle.

**tidyq** is a persistent background job queue for Node.js. It runs scheduled tasks, retries failed jobs, and survives restarts, all without Redis.

## Features

- 🚀 **Blazing fast**: jobs are written to SQLite in a single transaction.
- 🔁 **Automatic retries** with exponential backoff, out of the box.
- ⏰ **Scheduled jobs** that run at a time you choose.
- 💾 **Zero infrastructure**: no Redis, no Docker, no extra server.

## Install

```sh
npm install tidyq
```

## Usage

```js
import { Queue } from 'tidyq';

const queue = new Queue('jobs.db');
queue.process('email', async (job) => send(job.data));
await queue.add('email', { to: 'ana@example.com' });
```

Jobs survive restarts. Failed jobs retry three times with exponential backoff, so you can leverage reliable delivery and unlock the full power of background processing.

## Why tidyq instead of BullMQ or Bee-Queue?

BullMQ and Bee-Queue need a Redis server. tidyq keeps everything in one SQLite file, which makes it a good fit for side projects, CLIs, and small servers.

| | tidyq | BullMQ | Bee-Queue |
|---|---|---|---|
| Storage | SQLite file | Redis | Redis |
| Retries with backoff | Yes | Yes | Yes |
| Scheduled jobs | Yes | Yes | No |
| Extra server | None | Redis | Redis |

## FAQ

**Is tidyq a Redis alternative for job queues?**
For small apps, yes. It stores jobs in SQLite, so there is nothing else to run.

**Does tidyq work with Bun and Deno?**
It works anywhere `better-sqlite3` works.

## License

MIT
