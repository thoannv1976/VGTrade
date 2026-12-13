import type { LoggerService } from '@nestjs/common';

type Severity = 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR';

/** One JSON object per line, so Google Cloud Logging shows the severity and groups errors. */
export class CloudLogger implements LoggerService {
  private write(severity: Severity, message: unknown, params: unknown[]) {
    const context = typeof params.at(-1) === 'string' ? (params.at(-1) as string) : undefined;
    const error = [message, ...params].find((x): x is Error => x instanceof Error);
    const stack =
      error?.stack ??
      params.find((x): x is string => typeof x === 'string' && x.includes('\n    at '));
    const text = message instanceof Error ? message.message : String(message);
    process.stdout.write(
      `${JSON.stringify({ severity, message: stack ? `${text}\n${stack}` : text, context })}\n`,
    );
  }
  log(message: unknown, ...params: unknown[]) {
    // route listings at start-up are noise in the cloud log
    if (['RouterExplorer', 'RoutesResolver', 'InstanceLoader'].includes(String(params.at(-1))))
      return;
    this.write('INFO', message, params);
  }
  warn(message: unknown, ...params: unknown[]) {
    this.write('WARNING', message, params);
  }
  error(message: unknown, ...params: unknown[]) {
    this.write('ERROR', message, params);
  }
  debug(message: unknown, ...params: unknown[]) {
    this.write('DEBUG', message, params);
  }
}
