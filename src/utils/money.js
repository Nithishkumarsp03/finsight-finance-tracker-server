/**
 * Integer paise currency helpers to avoid floating-point precision drift.
 * 1 INR (Rs.) = 100 paise.
 */

function toPaise(rupees) {
  if (rupees === null || rupees === undefined || rupees === '') {
    return 0;
  }
  const num = typeof rupees === 'string' ? Number(rupees.replace(/,/g, '').trim()) : Number(rupees);
  if (!Number.isFinite(num)) {
    throw new Error(`Invalid monetary amount: ${rupees}`);
  }
  return Math.round(num * 100);
}

function toRupees(paise) {
  return Number((Number(paise || 0) / 100).toFixed(2));
}

function formatINR(paise) {
  const rupees = toRupees(paise);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

module.exports = {
  toPaise,
  toRupees,
  formatINR,
};
