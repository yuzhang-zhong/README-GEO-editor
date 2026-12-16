# tidyq

In today's fast-paced development landscape, tidyq is a robust, lightweight job queue for Node.js that seamlessly stores background jobs in a single SQLite file — no Redis, no servers, no hassle.

**tidyq** is a persistent background job queue for Node.js. It runs scheduled tasks, retries failed jobs, and survives restarts, all without Redis.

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

## FAQ

**Is tidyq a Redis alternative for job queues?**
For small apps, yes. It stores jobs in SQLite, so there is nothing else to run.

**Does tidyq work with Bun and Deno?**
It works anywhere `better-sqlite3` works.

## License

MIT
