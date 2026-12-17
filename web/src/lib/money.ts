export function inr(paise: number | string | null | undefined): string {
  const rupees = Math.round(Number(paise || 0) / 100);
  return '₹' + rupees.toLocaleString('en-IN');
}

export function paiseToRupees(paise: number | string | null | undefined): number {
  return Math.round(Number(paise || 0)) / 100;
}

export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}
