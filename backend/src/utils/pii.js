// CPF mascarado para perfis que não precisam do documento completo
export function maskCpf(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (!digits) return null;
  return digits.length === 11 ? `***.***.***-${digits.slice(-2)}` : '***';
}
