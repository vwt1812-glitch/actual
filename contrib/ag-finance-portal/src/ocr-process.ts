import { execFile } from 'node:child_process';

export function executeOCR(
  command: string,
  args: string[],
  signal: AbortSignal,
): Promise<{ stdout: string; stderr: string }> {
  signal.throwIfAborted();
  const isolated =
    process.platform === 'linux' && process.env.PORTAL_ISOLATED_OCR === '1';
  const executable = isolated ? 'prlimit' : command;
  const parameters = isolated
    ? ['--as=536870912', '--cpu=45', '--nofile=128', '--', command, ...args]
    : args;
  return new Promise((resolve, reject) => {
    // execFile's AbortSignal path can use SIGTERM independently of killSignal.
    // Kill explicitly and settle only once execFile has reaped the process.
    const child = execFile(
      executable,
      parameters,
      {
        encoding: 'utf8',
        timeout: 45000,
        killSignal: 'SIGKILL',
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
        // The isolated OCR service has one CPU. OpenMP oversubscription can
        // consume its quota waiting on other threads and hit the wall deadline.
        env: {
          ...process.env,
          OMP_THREAD_LIMIT: '1',
          OMP_NUM_THREADS: '1',
          OMP_WAIT_POLICY: 'PASSIVE',
        },
      },
      (error, stdout, stderr) => {
        signal.removeEventListener('abort', cancel);
        if (signal.aborted) reject(signal.reason);
        else if (error) reject(error);
        else resolve({ stdout, stderr });
      },
    );
    function cancel() {
      child.kill('SIGKILL');
    }
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
  });
}
