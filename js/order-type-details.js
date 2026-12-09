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
            name: 'الاسم',
            qty: 'الكمية',
            price: 'السعر',
            total: 'الإجمالي',
            discount: 'الخصم',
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
            name: 'Name',
            qty: 'Qty',
            price: 'Price',
            total: 'Total',
            discount: 'Disc',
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

    /* The items table. 58mm paper has no room for five columns: the discount
       column is dropped and a discounted line carries its discount under the
       item name, so headers and amounts never break mid-word. */
    window.ReceiptItemsTable = function (rows, opts) {
        var options = opts || {};
        var narrow = !!options.narrow;
        var labels = LABELS[options.lang === 'ar' || options.lang === 'en' ? options.lang : lang()];
        // 58mm: wide enough for "الكمية" on one line and for the numbers not to wrap,
        // leaving the name column room for a whole word (a longer single word still breaks).
        var widths = narrow ? ['34%', '17%', '24%', '25%'] : ['34%', '12%', '18%', '18%', '18%'];
        var columns = ['name', 'qty', 'price', 'total'];
        if (!narrow) columns.push('discount');

        var head = columns.map(function (key, i) {
            return '<th style="width:' + widths[i] + ';">' + esc(labels[key]) + '</th>';
        }).join('');

        var body = (rows || []).map(function (row) {
            var nameCell = '<td style="text-align:left;word-break:break-word;">' + esc(row.name);
            if (row.addons) nameCell += '<div style="font-size:0.85em;color:#555;">+ ' + esc(row.addons) + '</div>';
            nameCell += '</td>';

            var cells = [
                nameCell,
                '<td style="white-space:nowrap;">' + esc(row.qty) + '</td>',
                '<td style="white-space:nowrap;">' + esc(row.price) + '</td>',
                '<td style="white-space:nowrap;">' + esc(row.total) + '</td>'
            ];
            if (!narrow) cells.push('<td style="white-space:nowrap;">' + esc(row.discount || '-') + '</td>');
            var html = '<tr>' + cells.join('') + '</tr>';
            /* 58mm has no room for a discount column: the line discount gets its own
               full-width row under the item, where the label and amount stay on one line. */
            if (narrow && row.discount && clean(row.discount) !== '-') {
                html += '<tr><td colspan="4" style="text-align:right;font-size:0.85em;white-space:nowrap;padding-top:0;">' +
                    esc(labels.discount) + ': ' + esc(row.discount) + '</td></tr>';
            }
            return html;
        }).join('');

        return '<table style="table-layout:fixed;width:98%;border-collapse:collapse;margin:8px auto 4px;">' +
            '<thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table>';
    };

    var AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

    /* " (14%)" for a rate the sale really carries, nothing when it carries none,
     * so a missing rate never prints as a false 0%. Arabic receipts get Arabic-Indic
     * digits and the Arabic percent sign, like the rest of the Arabic paper. */
    window.ReceiptRate = function (percentage, lang) {
        var pct = Number(percentage);
        if (!(pct > 0)) return '';
        var text = String(Math.round(pct * 100) / 100);
        if (lang === 'ar') {
            text = text.replace(/[0-9]/g, function (d) { return AR_DIGITS[+d]; }) + '٪';
        } else {
            text = text + '%';
        }
        return ' (' + text + ')';
    };

    var DEFAULT_FOOTERS = [
        'thank you for your visit', 'thank you for your visit!',
        'thank you for your business', 'thank you for your business!',
        'شكراً لزيارتكم', 'شكرا لزيارتكم'
    ];

    /* The shop's footer prints as the shop typed it. When it is one of the built-in
     * defaults it follows the receipt language instead, so an Arabic sheet never
     * ends in English just because the setting was seeded in English. */
    window.ReceiptFooter = function (text, lang) {
        var value = String(text == null ? '' : text).trim();
        if (!value) return '';
        if (DEFAULT_FOOTERS.indexOf(value.toLowerCase()) === -1) return value;
        return lang === 'ar' ? 'شكراً لزيارتكم' : 'Thank you for your visit';
    };

    /* Footer QR: the F&B landing page, https://itqansolutions.org/tashgheel-restaurants.html
     * (the customer-facing Tashgheel F&B page, not the admin app). Generated once as an
     * SVG data URI so it prints sharp at 58mm and needs no network at print time. */
    var FOOTER_QR = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyMDAiIGhlaWdodD0iMjAwIiB2aWV3Qm94PSIwIDAgMzMgMzMiIHNoYXBlLXJlbmRlcmluZz0iY3Jpc3BFZGdlcyI+PHBhdGggZmlsbD0iI2ZmZmZmZiIgZD0iTTAgMGgzM3YzM0gweiIvPjxwYXRoIHN0cm9rZT0iIzAwMDAwMCIgZD0iTTAgMC41aDdtNCAwaDJtMSAwaDFtMSAwaDJtMSAwaDVtMiAwaDdNMCAxLjVoMW01IDBoMW0yIDBoMW0yIDBoMW0yIDBoMm00IDBoMW0yIDBoMW0xIDBoMW01IDBoMU0wIDIuNWgxbTEgMGgzbTEgMGgxbTEgMGg0bTIgMGgybTIgMGg2bTIgMGgxbTEgMGgzbTEgMGgxTTAgMy41aDFtMSAwaDNtMSAwaDFtMSAwaDFtMiAwaDFtMyAwaDFtMiAwaDJtMiAwaDNtMSAwaDFtMSAwaDNtMSAwaDFNMCA0LjVoMW0xIDBoM20xIDBoMW0xIDBoMW0xIDBoMW0zIDBoM20xIDBoNG0xIDBoMW0yIDBoMW0xIDBoM20xIDBoMU0wIDUuNWgxbTUgMGgxbTEgMGgxbTEgMGgxbTIgMGgxbTMgMGgybTEgMGgxbTMgMGgxbTEgMGgxbTUgMGgxTTAgNi41aDdtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDFtMSAwaDdNOCA3LjVoM20zIDBoMW0xIDBoMW0zIDBoNU0wIDguNWgxbTEgMGg1bTIgMGgzbTEgMGgybTIgMGgzbTIgMGgxbTEgMGgxbTEgMGg1TTAgOS41aDJtMSAwaDFtNCAwaDFtNCAwaDFtMiAwaDVtMiAwaDFtMiAwaDJtMSAwaDJtMSAwaDFNMSAxMC41aDJtMSAwaDEybTEgMGgxbTIgMGgxbTEgMGgxbTIgMGgxbTIgMGgxbTEgMGgyTTEgMTEuNWgxbTIgMGgxbTIgMGgxbTEgMGgxbTIgMGgybTEgMGg3bTIgMGgybTIgMGgzTTEgMTIuNWgxbTIgMGgxbTEgMGgxbTEgMGgxbTIgMGgybTEgMGgzbTIgMGgxbTIgMGgxbTIgMGgxbTEgMGgzbTIgMGgxTTAgMTMuNWg0bTEgMGgxbTEgMGgzbTIgMGgybTEgMGgxbTEgMGg0bTEgMGgybTEgMGgybTIgMGg0TTAgMTQuNWgxbTEgMGgxbTEgMGgxbTEgMGgxbTUgMGg2bTQgMGgxbTIgMGg3TTEgMTUuNWg0bTIgMGg2bTEgMGgybTIgMGgxbTEgMGgzbTIgMGgzbTEgMGgyTTAgMTYuNWgxbTIgMGgxMW0xIDBoM200IDBoMW0xIDBoMm0xIDBoMm0zIDBoMU0yIDE3LjVoMm00IDBoM20xIDBoMW0xIDBoMW0xIDBoMW0xIDBoNG0xIDBoMW0yIDBoMm0xIDBoMm0xIDBoMU0xIDE4LjVoMW0xIDBoMW0yIDBoMW00IDBoMW0xIDBoMW0xIDBoMm0xIDBoMW0xIDBoM200IDBoMm0xIDBoMk0wIDE5LjVoMW0xIDBoMW0yIDBoMW0xIDBoMm0xIDBoMW0xIDBoMW0xIDBoMW0xIDBoMW00IDBoMW0yIDBoOU0zIDIwLjVoMW0xIDBoMm03IDBoMW0zIDBoM20xIDBoMW0yIDBoMW0yIDBoMm0xIDBoMU0wIDIxLjVoMW0xIDBoMW00IDBoNG0yIDBoMW0xIDBoM20xIDBoMm0xIDBoMm0xIDBoMm0yIDBoMm0xIDBoMU0wIDIyLjVoMW0yIDBoNG0zIDBoMm0xIDBoMm0yIDBoMW0zIDBoMm0zIDBoMW0yIDBoM00wIDIzLjVoMW0yIDBoMW0zIDBoNG0yIDBoMW0yIDBoMW00IDBoMW0yIDBoMm0yIDBoNE0wIDI0LjVoMW0yIDBoMW0yIDBoNW02IDBoMW0xIDBoMW0yIDBoMW0xIDBoNW0yIDBoMU04IDI1LjVoNG0xIDBoMm0yIDBoMW0xIDBoNm0zIDBoMW0xIDBoMW0xIDBoMU0wIDI2LjVoN20yIDBoNW0xIDBoM201IDBoMm0xIDBoMW0xIDBoMW0xIDBoMk0wIDI3LjVoMW01IDBoMW0xIDBoN20xIDBoM20xIDBoNW0zIDBoM00wIDI4LjVoMW0xIDBoM20xIDBoMW0xIDBoMm0xIDBoM20xIDBoMm03IDBoNm0yIDBoMU0wIDI5LjVoMW0xIDBoM20xIDBoMW0xIDBoMW0xIDBoMm0xIDBoM20yIDBoNG0yIDBoMm0yIDBoMm0xIDBoMk0wIDMwLjVoMW0xIDBoM20xIDBoMW0xIDBoNG0yIDBoNW0yIDBoN20yIDBoMU0wIDMxLjVoMW01IDBoMW0yIDBoMm0xIDBoMW0xIDBoMm0yIDBoNW0yIDBoMW0yIDBoMW0xIDBoMU0wIDMyLjVoN20xIDBoM20xIDBoNG0xIDBoMW0xIDBoMm0xIDBoM20yIDBoMW0zIDBoMSIvPjwvc3ZnPgo=';

    window.ReceiptBrandFooter = function (opts) {
        var options = opts || {};
        var narrow = options.narrow !== false;
        var lang = options.lang === 'ar' ? 'ar' : 'en';
        var mm = narrow ? 15 : 17;
        var hint = lang === 'ar' ? 'امسح الكود للمزيد' : 'Scan for more';
        return '<div style="display:flex;align-items:center;justify-content:center;gap:5px;margin:4px 0 3mm;">' +
            '<img src="' + FOOTER_QR + '" alt="" style="width:' + mm + 'mm;height:' + mm + 'mm;display:block;">' +
            '<div dir="ltr" style="text-align:left;line-height:1.15;">' +
            '<div style="font-weight:bold;font-size:1.05em;">Tashgheel F&amp;B</div>' +
            '<div style="font-size:0.72em;color:#333;">' + hint + '</div>' +
            '</div></div>';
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
