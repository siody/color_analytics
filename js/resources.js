export const demoUrl = new URL('../assets/images/dolomites.jpg', import.meta.url);

export async function readContent() {
  const response = await fetch(new URL('../data/content.json', import.meta.url));
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}
