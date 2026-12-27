export function download(name: string, content: string, type: string): void {
  const a = document.createElement('a'),
    url = URL.createObjectURL(new Blob([content], { type }));
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60e3); // después de que el navegador lo haya guardado
}
