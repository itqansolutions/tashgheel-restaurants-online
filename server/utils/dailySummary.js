// What one receipt adds to its branch's day, and which day that is.
//
// The day comes from the receipt's own timestamp on the branch clock, never from
// "whenever this row was written", so a sale queued on a till that lost its
// connection and replayed after midnight still lands on the day it was rung.
// The method buckets are filled exactly the way the shift close fills them, so a
// day and a shift can never disagree about the same receipt.

const { localDateKey } = require('./businessDay');

function summaryDelta(sale) {
    const isVoid = sale.status === 'void';
    const isRefund = sale.status === 'refunded';
    const counted = !isVoid && !isRefund;
    const items = Array.isArray(sale.items) ? sale.items : [];
    const costTotal = items.reduce((sum, i) => sum + ((Number(i.cost) || 0) * (Number(i.qty) || 0)), 0);

    const delta = {
        totalRevenue: counted ? (Number(sale.total) || 0) : 0,
        totalOrders: counted ? 1 : 0,
        totalDiscount: counted ? (Number(sale.discount) || 0) : 0,
        totalTax: counted ? (Number(sale.tax) || 0) : 0,
        totalCost: counted ? costTotal : 0,
        voidsCount: isVoid ? 1 : 0,
        voidsValue: isVoid ? (Number(sale.total) || 0) : 0,
        cashTotal: 0,
        cardTotal: 0,
        mobileTotal: 0
    };

    if (counted) {
        const method = sale.method;
        if (method === 'cash') delta.cashTotal += Number(sale.total) || 0;
        else if (method === 'card') delta.cardTotal += Number(sale.total) || 0;
        else if (method === 'mobile') delta.mobileTotal += Number(sale.total) || 0;
        else if (method === 'split') {
            delta.cashTotal += Number(sale.splitCash) || 0;
            delta.cardTotal += Number(sale.splitCard) || 0;
        }
        // talabat_cash / talabat_visa are settled by the provider and never enter the
        // drawer, so - as at the shift close - they count in the day's revenue only.
    }

    return delta;
}

// Upserts the receipt into its day. `client` is prisma or a transaction client, so a
// caller that writes the sale inside a transaction can keep the two together.
async function recordSaleInDailySummary(client, sale, timeZone) {
    const date = localDateKey(sale.date || new Date(), timeZone);
    if (!date) return null;
    const delta = summaryDelta(sale);
    await client.dailySummary.upsert({
        where: { tenantId_branchId_date: { tenantId: sale.tenantId, branchId: sale.branchId, date } },
        update: Object.fromEntries(Object.entries(delta).map(([key, value]) => [key, { increment: value }])),
        create: { tenantId: sale.tenantId, branchId: sale.branchId, date, ...delta }
    });
    return date;
}

module.exports = { summaryDelta, recordSaleInDailySummary };
