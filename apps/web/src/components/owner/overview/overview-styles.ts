export const CARD =
  'rounded-2xl border border-[#E3DFEF] bg-white p-4 shadow-[0_1px_3px_rgba(35,30,92,0.05),0_14px_34px_-18px_rgba(35,30,92,0.16)] sm:p-5';

/** A row inside a card that lifts out of it on hover. */
export const TILE =
  'group rounded-xl border border-[#ECE9F6] bg-[#FAF9FE]/70 p-3.5 transition-all duration-200 hover:border-[#C7D2FE] hover:bg-white hover:shadow-[0_6px_18px_-12px_rgba(35,30,92,0.22)]';

export const PILL =
  'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold leading-4!';

export const TONES = {
  violet: 'bg-[#EFEAFE] text-[#5B3FF6]',
  indigo: 'bg-[#ECEDF6] text-[#2E3268]',
  amber: 'bg-[#FEF3C7] text-[#92400E]',
  emerald: 'bg-[#DCFCE7] text-[#047857]',
  slate: 'bg-[#F1F5F9] text-[#475569]',
  red: 'bg-[#FEE2E2] text-[#991B1B]',
} as const;
export type Tone = keyof typeof TONES;
