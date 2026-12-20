// Only the kind of error and where it happened. The message is left out because
// it can contain a URL, a header value or a payload.
export function describeError(error) {
  const name = error?.name ?? 'Error';
  const code = /^\w+$/.test(error?.code ?? '') ? ` (${error.code})` : '';
  const positions = String(error?.stack ?? '')
    .replace(String(error?.message), '')
    .split('\n')
    .filter((line) => /^\s+at .+:\d+:\d+\)?$/.test(line));
  return [`${name}${code}`, ...positions].join('\n');
}
