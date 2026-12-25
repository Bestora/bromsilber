#!/usr/bin/env node
import { EXIT, main } from './index.ts'

// `bromsilber films | head` closes the pipe early; that is not an error.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(0)
  throw error
})

// A graphics job cannot be called back, so Ctrl-C ends the process. Files are written in one synchronous call, which this cannot cut.
process.on('SIGINT', () => {
  process.stderr.write('\nInterrupted\n')
  process.exit(EXIT.interrupted)
})

process.exitCode = await main(process.argv.slice(2), {
  out: text => process.stdout.write(text + '\n'),
  err: text => process.stderr.write(text + '\n'),
  progress: process.stderr.isTTY ? text => process.stderr.write(`\r\x1b[K${text}`) : undefined,
  width: process.stdout.isTTY ? process.stdout.columns : undefined,
})
