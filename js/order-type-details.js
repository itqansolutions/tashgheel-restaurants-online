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
        /* 58mm: the Arabic header "الكمية" needs a wider qty column than the
           English "Qty" did, or it breaks in the middle of the word. */
        var widths = narrow ? ['32%', '21%', '24%', '23%'] : ['34%', '12%', '18%', '18%', '18%'];
        var columns = ['name', 'qty', 'price', 'total'];
        if (!narrow) columns.push('discount');

        var head = columns.map(function (key, i) {
            return '<th style="width:' + widths[i] + ';' + (narrow ? 'padding:2px 1px;font-size:9px;letter-spacing:0;word-break:normal;overflow-wrap:anywhere;' : '') + '">' + esc(labels[key]) + '</th>';
        }).join('');

        var body = (rows || []).map(function (row) {
            var nameCell = '<td style="text-align:left;word-break:break-word;">' + esc(row.name);
            if (row.options) nameCell += '<div style="font-size:0.85em;color:#555;">\u2022 ' + esc(row.options) + '</div>';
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

    /* Footer QR: the short F&B link, https://itqansolutions.org/fb, which redirects to
     * the customer-facing Tashgheel F&B page. Version 2, 25 modules, error correction L,
     * 2-module quiet zone baked in: 29 modules across, so at 10mm each module is
     * 0.34mm = 2.8 dots on a 203dpi head. Measured floor on a 58mm sheet: decodes at
     * 8mm, dead at 7mm. Generated once as an SVG data URI so it prints sharp and needs
     * no network at print time. */
    var FOOTER_QR = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyOSAyOSIgc2hhcGUtcmVuZGVyaW5nPSJjcmlzcEVkZ2VzIj48cGF0aCBmaWxsPSIjZmZmZmZmIiBkPSJNMCAwaDI5djI5SDB6Ii8+PHBhdGggc3Ryb2tlPSIjMDAwMDAwIiBkPSJNMiAyLjVoN201IDBoMW0xIDBoMW0xIDBoMW0xIDBoN00yIDMuNWgxbTUgMGgxbTEgMGgxbTEgMGgxbTEgMGgxbTEgMGgzbTEgMGgxbTUgMGgxTTIgNC41aDFtMSAwaDNtMSAwaDFtNCAwaDJtMiAwaDJtMSAwaDFtMSAwaDNtMSAwaDFNMiA1LjVoMW0xIDBoM20xIDBoMW0xIDBoM20xIDBoNW0xIDBoMW0xIDBoM20xIDBoMU0yIDYuNWgxbTEgMGgzbTEgMGgxbTIgMGgxbTEgMGgxbTEgMGgxbTIgMGgxbTEgMGgxbTEgMGgzbTEgMGgxTTIgNy41aDFtNSAwaDFtMSAwaDJtMiAwaDFtMiAwaDFtMiAwaDFtNSAwaDFNMiA4LjVoN20xIDBoMW0xIDBoMW0xIDBoMW0xIDBoMW0xIDBoMW0xIDBoN00xMSA5LjVoM20yIDBoM00yIDEwLjVoNW0xIDBoNG0yIDBoM20yIDBoMW0xIDBoMW0xIDBoMW0xIDBoMU00IDExLjVoMm0xIDBoMW0yIDBoMW0xIDBoMm0xIDBoMW0yIDBoMm0xIDBoMW0zIDBoMU0yIDEyLjVoMW0yIDBoMm0xIDBoMm0yIDBoMW0yIDBoN20xIDBoMW0xIDBoMk01IDEzLjVoMW00IDBoMW0yIDBoMW0yIDBoMW0xIDBoMW0xIDBoMW0xIDBoMW0zIDBoMU00IDE0LjVoMW0xIDBoMW0xIDBoMm0xIDBoNm0yIDBoMm0xIDBoMW0xIDBoM00yIDE1LjVoM20xIDBoMW0zIDBoMm0xIDBoM20yIDBoMm0xIDBoMW0xIDBoMW0xIDBoMU0yIDE2LjVoMW0xIDBoN20xIDBoMW0yIDBoNG0xIDBoNG0xIDBoMk0yIDE3LjVoMW0xIDBoMW0yIDBoMW0xIDBoMm0yIDBoMW01IDBoNG0zIDBoMU0yIDE4LjVoMW0yIDBoMm0xIDBoNG0yIDBoOW0xIDBoMU0xMCAxOS41aDFtMiAwaDFtMiAwaDFtMSAwaDFtMyAwaDJNMiAyMC41aDdtMSAwaDNtMSAwaDJtMiAwaDFtMSAwaDFtMSAwaDFtMSAwaDNNMiAyMS41aDFtNSAwaDFtMyAwaDNtMSAwaDFtMSAwaDFtMyAwaDJtMSAwaDJNMiAyMi41aDFtMSAwaDNtMSAwaDFtMSAwaDFtMSAwaDFtMiAwaDFtMSAwaDZtMSAwaDJNMiAyMy41aDFtMSAwaDNtMSAwaDFtMSAwaDFtMiAwaDFtMSAwaDFtMSAwaDRtMSAwaDVNMiAyNC41aDFtMSAwaDNtMSAwaDFtMSAwaDNtMiAwaDJtMSAwaDFtNCAwaDJtMSAwaDFNMiAyNS41aDFtNSAwaDFtMSAwaDJtMSAwaDFtMyAwaDJtMSAwaDRtMiAwaDFNMiAyNi41aDdtMSAwaDFtMiAwaDRtMiAwaDgiLz48L3N2Zz4K';

    window.ReceiptBrandFooter = function (opts) {
        var options = opts || {};
        var narrow = options.narrow !== false;
        var lang = options.lang === 'ar' ? 'ar' : 'en';
        /* 10mm on 58mm paper, 12mm on 80mm: the QR only has to carry the short link now,
         * and anything under 8mm stops scanning on a thermal head. */
        var mm = narrow ? 10 : 12;
        var hint = lang === 'ar' ? 'امسح الكود للمزيد' : 'Scan for more';
        /* One centred group under the centred thank-you line: QR beside the brand and hint,
         * which are centred under each other, so the space left over is equal on both sides. */
        return '<div style="display:flex;align-items:center;justify-content:center;gap:2.5mm;margin:4px 0 3mm;">' +
            '<img src="' + FOOTER_QR + '" alt="" style="width:' + mm + 'mm;height:' + mm + 'mm;display:block;flex:none;">' +
            '<div dir="ltr" style="text-align:center;line-height:1.2;">' +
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
