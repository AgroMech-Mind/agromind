/** Dirección y clave pública del proyecto. No son secretos: los permisos los pone la base (RLS). */
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? 'https://ajojewygtewwjiecjmnh.supabase.co';
export const SUPABASE_KEY: string = import.meta.env.VITE_SUPABASE_KEY ?? 'sb_publishable_dyE2AagQzlD3GeEo6pZVwg_7UXkoKbc';
