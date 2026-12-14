/**
 * File reads run on a small pool of threads (4 by default). A read that waits for
 * a cloud download holds its thread, so a few of them would stop all file access,
 * also for cases that are on this computer. Must be imported before anything
 * that uses the pool.
 */
process.env.UV_THREADPOOL_SIZE ??= '64';
