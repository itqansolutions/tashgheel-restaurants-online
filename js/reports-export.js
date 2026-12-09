/**
 * TASGHHEEL REPORTS EXPORT ENGINE
 * PDF, Excel, and Print Functionality
 * Phase 7: Separation of Concerns
 */

window.ReportExport = {
    // === EXCEL EXPORT ===
    exportToExcel(activeTab) {
        if (document.querySelector('.report-card[aria-invalid=true]')) return;
        if (typeof XLSX === 'undefined') {
            alert('Excel library not loaded. Please check connection.');
            return;
        }

        let tableId = '';
        let title = 'Report';

        switch (activeTab) {
            case 'live': tableId = 'table-recent-orders'; title = 'Live_Monitor_Report'; break;
            case 'sales': tableId = 'table-category-perf'; title = 'Sales_Performance'; break;
            case 'cogs': tableId = 'table-cogs-products-export'; title = 'COGS_Analysis'; break;
            case 'expenses': tableId = 'table-expenses-export'; title = 'Expense_Report'; break;
            case 'inventory-report': tableId = 'table-inventory-export'; title = 'Inventory_Health'; break;
            case 'delivery': tableId = 'table-delivery-export'; title = 'Delivery_Driver_Performance'; break;
            default: alert("No exportable table in this view"); return;
        }

        const table = document.getElementById(tableId);
        if (!table || table.rows.length === 0) {
            alert('No data to export.');
            return;
        }

        const wb = XLSX.utils.table_to_book(table, { sheet: "Sheet1" });
        XLSX.writeFile(wb, `${title}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    },

    // === PDF EXPORT ===
    exportToPDF(activeTab) {
        if (document.querySelector('.report-card[aria-invalid=true]')) return;
        if (typeof html2pdf === 'undefined') {
            alert('PDF library not loaded.');
            return;
        }

        let elementId = '';
        let title = 'Report';

        switch (activeTab) {
            case 'live': elementId = 'card-live'; title = 'Live_Monitor'; break;
            case 'sales': elementId = 'card-sales'; title = 'Sales_Report'; break;
            case 'cogs': elementId = 'card-cogs'; title = 'COGS_Report'; break;
            case 'expenses': elementId = 'card-expenses'; title = 'Expenses_Report'; break;
            case 'inventory-report': elementId = 'card-inventory-report'; title = 'Inventory_Report'; break;
            case 'delivery': elementId = 'card-delivery'; title = 'Delivery_Report'; break;
        }

        const element = document.getElementById(elementId);
        if (!element) return;

        const opt = {
            margin: 0.2,
            filename: `${title}_${new Date().toISOString().split('T')[0]}.pdf`,
            image: { type: 'jpeg', quality: 0.98 },
            html2canvas: { scale: 2, useCORS: true },
            jsPDF: { unit: 'in', format: 'a4', orientation: 'landscape' }
        };

        html2pdf().set(opt).from(element).save();
    },

    // === PRINT ===
    printCurrentView(activeTab) {
        if (document.querySelector('.report-card[aria-invalid=true]')) return;
        let elementId = '';
        switch (activeTab) {
            case 'live': elementId = 'card-live'; break;
            case 'sales': elementId = 'card-sales'; break;
            case 'cogs': elementId = 'card-cogs'; break;
            case 'expenses': elementId = 'card-expenses'; break;
            case 'inventory-report': elementId = 'card-inventory-report'; break;
            case 'delivery': elementId = 'card-delivery'; break;
        }

        const element = document.getElementById(elementId);
        if (!element) return;

        // No popup window: a popup can be blocked and then nothing prints. The document
        // goes straight to the shared print path (silent on the reports printer, or saved as PDF).
        const ar = localStorage.getItem('pos_language') === 'ar';
        const clone = element.cloneNode(true);
        clone.querySelectorAll('button, script, .no-print').forEach(n => n.remove());
        const doc = '<!doctype html><html dir="' + (ar ? 'rtl' : 'ltr') + '"><head><meta charset="utf-8"><title>Report</title>' +
            '<style>body{font-family:Arial,"Segoe UI",sans-serif;padding:20px;color:#000;} table{width:100%;border-collapse:collapse;font-size:12px;} th,td{border:1px solid #ddd;padding:8px;} .hidden{display:none!important;}</style>' +
            '</head><body>' + clone.innerHTML + '</body></html>';
        if (window.printPopup) window.printPopup(doc, { kind: 'report', paper: 'A4', title: 'Report' });
        else window.print();
    }
};
