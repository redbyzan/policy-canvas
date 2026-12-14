export function encodeAttachment({ file, name }: { file: Blob; name: string }): Promise<{ name: string; data: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name, data: String(reader.result).split(',')[1] ?? '' });
    reader.onerror = () => reject(new Error(name + '을 읽지 못했습니다. 파일을 다시 선택해 주세요.'));
    reader.readAsDataURL(file);
  });
}
