import { z } from 'zod';

// saldo único: dinheiro da loja e banco são tratados como um só
export const UNIFIED_LOCATION = 'DRAWER';
// aceita valores antigos por compatibilidade, mas sempre normaliza para o local único
export const location = z.enum(['DRAWER', 'BANK']).transform(() => UNIFIED_LOCATION);
