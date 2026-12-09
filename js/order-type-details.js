/* Order-type details on printed receipts, pre-bills and invoices.
 *
 * Delivery  : customer name, mobile, full address, and the delivery man.
 *             The POS stores the delivery man in sale.salesman for delivery
 *             orders (the salesman picker is labelled "Delivery Man" then).
 * Dine-in   : the table, and the waiter when the sale carries one.
 * Take away : nothing beyond the order type. A customer name is printed only
 *             when the cashier attached one; never a phone or an address.
 *
 * A field the order does not have is never printed, so a missing value never
 * leaves a blank label on the paper. Labels are plain text: emojis print as
 * empty boxes on thermal printers.
 *
 * Usage:  window.OrderDetailsBlock(sale)   -> HTML string for the receipt body
 *         window.OrderTypeLabel('delivery') -> 'توصيل' / 'Delivery'
 */
(function () {
    'use strict';

    var LABELS = {
        ar: {
            order: 'نوع الطلب',
            dine_in: 'صالة',
            take_away: 'تيك أواي',
            delivery: 'توصيل',
            customer: 'العميل',
            mobile: 'الموبايل',
            address: 'العنوان',
            table: 'الطاولة',
            waiter: 'الويتر',
            driver: 'الطيار',
            building: 'عمارة',
            floor: 'دور',
            apt: 'شقة'
        },
        en: {
            order: 'Order',
            dine_in: 'Dine In',
            take_away: 'Take Away',
            delivery: 'Delivery',
            customer: 'Customer',
            mobile: 'Mobile',
            address: 'Address',
            table: 'Table',
            waiter: 'Waiter',
            driver: 'Delivery man',
            building: 'Bldg',
            floor: 'Fl',
            apt: 'Apt'
        }
    };

    function lang() {
        try { return (localStorage.getItem('pos_language') || 'en') === 'ar' ? 'ar' : 'en'; } catch (e) { return 'en'; }
    }

    function esc(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function clean(value) {
        return (value == null ? '' : String(value)).replace(/\s+/g, ' ').trim();
    }

    function orderTypeOf(order) {
        var type = clean(order && order.orderType).toLowerCase();
        if (type === 'dine_in' || type === 'dinein' || type === 'dine-in') return 'dine_in';
        if (type === 'delivery') return 'delivery';
        return 'take_away';
    }

    /* One address as the POS stores it: {area, street, building, floor, apt, extra}
       Older records hold a plain string. Empty parts are dropped, never printed. */
    function addressLines(address, labels) {
        if (!address) return [];
        if (typeof address === 'string') return clean(address) ? [clean(address)] : [];

        var out = [];
        var first = [clean(address.area), clean(address.street)].filter(Boolean).join(' - ');
        if (first) out.push(first);

        var unit = [
            clean(address.building) ? labels.building + ' ' + clean(address.building) : '',
            clean(address.floor) ? labels.floor + ' ' + clean(address.floor) : '',
            clean(address.apt) ? labels.apt + ' ' + clean(address.apt) : ''
        ].filter(Boolean).join(' / ');
        if (unit) out.push(unit);

        var extra = clean(address.extra);
        if (extra) out.push(extra);
        return out;
    }

    function line(label, value) {
        var text = clean(value);
        if (!text) return '';
        return '<p style="word-break:break-word;overflow-wrap:anywhere;">' +
            '<strong>' + esc(label) + ':</strong> ' + esc(text) + '</p>';
    }

    /* A receipt line label: the app's own text without its trailing colon (the
       templates add one), a plain fallback when the text is missing, and never
       the raw key printed on the paper. */
    window.ReceiptText = function (key, fallback) {
        var entry = window.translations && window.translations[key];
        var value = entry && entry[lang()] ? String(entry[lang()]).trim() : '';
        value = value.replace(/[:\uFF1A]\s*$/, '').trim();
        if (value) return value;
        if (fallback && typeof fallback === 'object') return fallback[lang()] || fallback.en || '';
        return String(fallback || '');
    };

    window.OrderTypeLabel = function (type) {
        var labels = LABELS[lang()];
        return labels[orderTypeOf({ orderType: type })];
    };

    /* Returns the receipt lines for this order type, as one HTML block. */
    window.OrderDetailsBlock = function (order, opts) {
        if (!order) return '';
        var options = opts || {};
        var labels = LABELS[options.lang === 'ar' || options.lang === 'en' ? options.lang : lang()];
        var type = orderTypeOf(order);
        var customer = order.customer && typeof order.customer === 'object' ? order.customer : null;
        var html = '<div class="order-details">';

        if (options.showType !== false) {
            html += '<p><strong>' + esc(labels.order) + ': ' + esc(labels[type]) + '</strong></p>';
        }

        if (type === 'delivery') {
            html += line(labels.customer, customer && customer.name);
            html += line(labels.mobile, customer && customer.mobile);
            var address = customer ? addressLines(customer.address, labels) : [];
            if (address.length) {
                html += '<p style="word-break:break-word;overflow-wrap:anywhere;"><strong>' + esc(labels.address) + ':</strong> ' +
                    address.map(esc).join('<br>') + '</p>';
            }
            html += line(labels.driver, order.salesman);
        } else if (type === 'dine_in') {
            html += line(labels.table, order.tableName || order.tableId);
            html += line(labels.waiter, order.salesman);
            html += line(labels.customer, customer && customer.name);
        } else {
            html += line(labels.customer, customer && customer.name);
        }

        return html + '</div>';
    };
})();
