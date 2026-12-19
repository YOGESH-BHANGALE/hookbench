export async function getHealth() {
  const response = await fetch('/api/health');

  // 503 is an expected answer: its JSON body says the database is unavailable.
  if (!response.ok && response.status !== 503) {
    throw new Error(`Health check failed with HTTP ${response.status}`);
  }

  return response.json();
}
