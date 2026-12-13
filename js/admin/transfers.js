// TUKNBD Admin Panel — Transfer Management Module
// Extracted without changing existing transfer logic.
    // ============================================================
// 🔄 ADMIN TRANSFER MANAGEMENT
// ============================================================

let allTransfersData = [];

async function loadTransferStats() {
    const container = document.getElementById('transferStatsCards');
    if (!container) return;
    
    const client = initSupabaseClient();   // ✅ ঠিক করা হয়েছে
    
    try {
        const { data, error } = await client.rpc('get_transfer_stats');
        if (error) throw error;
        
        const stats = data || {};
        
        container.innerHTML = `
            <div class="bg-gradient-to-br from-purple-500 to-blue-600 rounded-xl p-3 text-white shadow-md">
                <div class="flex items-center justify-between">
                    <div>
                        <p class="text-[10px] opacity-90">মোট ট্রান্সফার</p>
                        <p class="text-xl font-extrabold">${(stats.total_transfers || 0).toLocaleString('bn-BD')}</p>
                    </div>
                    <i class="fas fa-exchange-alt text-2xl opacity-50"></i>
                </div>
            </div>
            
            <div class="bg-gradient-to-br from-amber-500 to-orange-500 rounded-xl p-3 text-white shadow-md">
                <div class="flex items-center justify-between">
                    <div>
                        <p class="text-[10px] opacity-90">বিচারাধীন</p>
                        <p class="text-xl font-extrabold">${(stats.pending_count || 0).toLocaleString('bn-BD')}</p>
                    </div>
                    <i class="fas fa-clock text-2xl opacity-50"></i>
                </div>
            </div>
            
            <div class="bg-gradient-to-br from-emerald-500 to-green-600 rounded-xl p-3 text-white shadow-md">
                <div class="flex items-center justify-between">
                    <div>
                        <p class="text-[10px] opacity-90">সম্পন্ন</p>
                        <p class="text-xl font-extrabold">${(stats.completed_count || 0).toLocaleString('bn-BD')}</p>
                    </div>
                    <i class="fas fa-check-circle text-2xl opacity-50"></i>
                </div>
            </div>
            
            <div class="bg-gradient-to-br from-gray-700 to-gray-900 rounded-xl p-3 text-white shadow-md">
                <div class="flex items-center justify-between">
                    <div>
                        <p class="text-[10px] opacity-90">মোট পরিমাণ</p>
                        <p class="text-xl font-extrabold">৳${Number(stats.total_amount || 0).toLocaleString('bn-BD')}</p>
                    </div>
                    <i class="fas fa-money-bill-wave text-2xl opacity-50"></i>
                </div>
            </div>
        `;
    } catch(e) {
        console.error('❌ Stats error:', e);
        container.innerHTML = '<p class="col-span-full text-center text-red-500">Stats লোড করতে ব্যর্থ</p>';
    }
}

async function loadAllTransfers() {
    console.log('🔄 সব ট্রান্সফার লোড হচ্ছে...');
    
    const tbody = document.getElementById('allTransfersTableBody');
    if (!tbody) return;
    
    tbody.innerHTML = `
        <tr>
            <td colspan="8" class="text-center py-8">
                <div class="loading-spinner mx-auto"></div>
                <p class="text-gray-400 text-sm mt-2">লোড হচ্ছে...</p>
            </td>
        </tr>
    `;
    
    const client = await initSupabase();
    if (!client) {
        tbody.innerHTML = '<tr><td colspan="8" class="text-center py-4 text-red-500">সংযোগ সমস্যা!</td></tr>';
        return;
    }
    
    try {
        // ফিল্টার মান
        const search = document.getElementById('transferSearchInput')?.value?.trim() || null;
        const status = document.getElementById('transferStatusFilter')?.value || null;
        const type = document.getElementById('transferTypeFilter')?.value || null;
        const fromDate = document.getElementById('transferFromDate')?.value || null;
        const toDate = document.getElementById('transferToDate')?.value || null;
        
        const { data, error } = await client.rpc('get_all_transfers', {
            p_search: search,
            p_status: status,
            p_transfer_type: type,
            p_from_date: fromDate ? fromDate + 'T00:00:00Z' : null,
            p_to_date: toDate ? toDate + 'T23:59:59Z' : null
        });
        
        if (error) throw error;
        
        allTransfersData = data || [];
        console.log(`✅ ${allTransfersData.length} টি ট্রান্সফার পাওয়া গেছে`);
        
        // Count Badge
        const badge = document.getElementById('transfersCountBadge');
        if (badge) badge.textContent = allTransfersData.length;
        
        // Empty state
        if (allTransfersData.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="8" class="text-center py-8 text-gray-400">
                        <i class="fas fa-inbox text-4xl block mb-2 text-gray-300"></i>
                        <p class="font-medium">📭 কোনো ট্রান্সফার নেই</p>
                        <p class="text-xs mt-1">ফিল্টার পরিবর্তন করে দেখুন</p>
                    </td>
                </tr>
            `;
            return;
        }
        
        // রেন্ডার
        tbody.innerHTML = allTransfersData.map(t => {
            // Date format
            let dateStr = '-';
            if (t.requested_at) {
                try {
                    let dateVal = String(t.requested_at);
                    dateVal = dateVal.replace(/\+00:00$/, 'Z').replace(/\+00$/, 'Z').replace(/\+0000$/, 'Z');
                    if (dateVal.includes(' ') && !dateVal.includes('T')) dateVal = dateVal.replace(' ', 'T');
                    if (!dateVal.includes('Z') && !dateVal.match(/[+-]\d{2}:\d{2}$/)) dateVal += 'Z';
                    
                    const d = new Date(dateVal);
                    if (!isNaN(d.getTime())) {
                        const parts = new Intl.DateTimeFormat('en-GB', {
                            timeZone: 'Asia/Dhaka',
                            year: 'numeric', month: '2-digit', day: '2-digit',
                            hour: '2-digit', minute: '2-digit', hour12: true
                        }).formatToParts(d);
                        const get = (type) => parts.find(p => p.type === type)?.value || '';
                        const BANGLA_MONTHS = ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'];
                        dateStr = `${get('day')} ${BANGLA_MONTHS[parseInt(get('month'))-1]}, ${get('year')}<br><span class="text-[9px] text-gray-400">${get('hour')}:${get('minute')} ${get('dayPeriod')}</span>`;
                    }
                } catch(e) {}
            }
            
            // Status badge
            let statusClass = 'bg-amber-100 text-amber-700';
            let statusText = '⏳ বিচারাধীন';
            if (t.status === 'completed' || t.status === 'approved') {
                statusClass = 'bg-emerald-100 text-emerald-700';
                statusText = '✅ সম্পন্ন';
            } else if (t.status === 'rejected') {
                statusClass = 'bg-red-100 text-red-700';
                statusText = '❌ বাতিল';
            }
            
            // Type badge
            const isInternal = t.transfer_type === 'ইন্টারনাল ট্রান্সফার';
            const typeBadge = isInternal 
                ? '<span class="bg-blue-100 text-blue-700 text-[10px] font-bold px-2 py-0.5 rounded-full">🔄 ইন্টারনাল</span>'
                : '<span class="bg-purple-100 text-purple-700 text-[10px] font-bold px-2 py-0.5 rounded-full">👥 সদস্য→সদস্য</span>';
            
            // Action buttons
            let actions = `
                <button onclick="viewTransferDetails(${t.id}, '${t.source_table}')" 
                        class="text-blue-500 hover:text-blue-700 mx-1" title="বিস্তারিত">
                    <i class="fas fa-eye"></i>
                </button>
            `;
            
            // Approve/Reject (শুধু pending member→member)
            if (t.status === 'pending' && !isInternal) {
                actions += `
                    <button onclick="approveTransfer(${t.id})" 
                            class="text-emerald-500 hover:text-emerald-700 mx-1" title="অনুমোদন">
                        <i class="fas fa-check"></i>
                    </button>
                    <button onclick="rejectTransfer(${t.id})" 
                            class="text-red-500 hover:text-red-700 mx-1" title="বাতিল">
                        <i class="fas fa-times"></i>
                    </button>
                `;
            }
            
            return `
                <tr class="border-b hover:bg-gray-50 ${isInternal ? 'bg-blue-50/30' : ''}">
                    <td class="p-3 text-xs">${dateStr}</td>
                    <td class="p-3 text-center">${typeBadge}</td>
                    <td class="p-3 text-xs">
                        <div class="font-semibold text-gray-800">${t.sender_name || '-'}</div>
                        <div class="text-[10px] text-gray-500">${t.from_member_id || '-'}</div>
                        ${t.sender_mobile ? `<div class="text-[10px] text-gray-400">📱 ${t.sender_mobile}</div>` : ''}
                    </td>
                    <td class="p-3 text-xs">
                        <div class="font-semibold text-gray-800">${t.receiver_name || '-'}</div>
                        <div class="text-[10px] text-gray-500">${t.to_member_id || '-'}</div>
                        ${t.receiver_mobile ? `<div class="text-[10px] text-gray-400">📱 ${t.receiver_mobile}</div>` : ''}
                    </td>
                    <td class="p-3 text-right">
                        <span class="font-bold text-purple-600">৳${Number(t.amount || 0).toLocaleString('bn-BD')}</span>
                    </td>
                    <td class="p-3 text-center">
                        <span class="${statusClass} text-[10px] font-bold px-2 py-1 rounded-full">${statusText}</span>
                    </td>
                    <td class="p-3 text-xs text-gray-600">${t.fund_type || '-'}</td>
                    <td class="p-3 text-center text-xs">${actions}</td>
                </tr>
            `;
        }).join('');
        
    } catch(e) {
        console.error('❌ Transfer load error:', e);
        tbody.innerHTML = `<tr><td colspan="8" class="text-center py-4 text-red-500">❌ ${e.message}</td></tr>`;
    }
}

// ═══════════════════════════════════════════════════════════
// 🎯 Actions
// ═══════════════════════════════════════════════════════════

async function viewTransferDetails(id, sourceTable) {
    console.log('👁️ View details:', id, sourceTable);
    
    const transfer = allTransfersData.find(t => 
        t.id === parseInt(id) && t.source_table === sourceTable
    );
    
    if (!transfer) {
        showToast('ট্রান্সফার পাওয়া যায়নি', 'error');
        return;
    }
    
    // Modal populate (আপনার existing modal ব্যবহার করে)
    const modal = document.getElementById('transferDetailModal');
    if (!modal) {
        // Simple alert fallback
        alert(`
ট্রান্সফার বিস্তারিত:
━━━━━━━━━━━━━━━━━━
ID: ${transfer.id}
ধরন: ${transfer.transfer_type}
প্রেরক: ${transfer.sender_name} (${transfer.from_member_id})
গ্রহীতা: ${transfer.receiver_name} (${transfer.to_member_id})
পরিমাণ: ৳${transfer.amount}
ফান্ড: ${transfer.fund_type}
স্ট্যাটাস: ${transfer.status}
Transaction ID: ${transfer.transaction_id || 'N/A'}
Note: ${transfer.note || 'N/A'}
        `);
        return;
    }
    
    // Modal দিয়ে show করুন
    // ... আপনার modal content
}

async function approveTransfer(id) {
    if (!confirm('এই ট্রান্সফার অনুমোদন করবেন?\n\n⚠️ অনুমোদন করলে টাকা প্রেরকের ব্যালেন্স থেকে কেটে গ্রহীতার ব্যালেন্সে যোগ হবে।')) return;
    
    const client = await initSupabase();
    if (!client) return;
    
    try {
        const { data, error } = await client.rpc('approve_transfer', {
            p_transfer_id: id,
            p_admin_id: currentAdmin?.id || 'admin'
        });
        
        if (error) throw error;
        
        if (data?.success) {
            showToast('✅ ট্রান্সফার অনুমোদিত!', 'success');
            await loadAllTransfers();
            await loadTransferStats();
        } else {
            showToast('❌ ' + (data?.message || 'ব্যর্থ'), 'error');
        }
    } catch(e) {
        console.error('Approve error:', e);
        showToast('❌ অনুমোদন ব্যর্থ: ' + e.message, 'error');
    }
}

    async function rejectTransfer(id) {
        const reason = prompt('বাতিলের কারণ লিখুন:');
        if (!reason) return;
        
        const client = await initSupabase();
        if (!client) return;
        
        try {
            const { error } = await client
                .from('transfers')
                .update({ 
                    status: 'rejected',
                    note: (await client.from('transfers').select('note').eq('id', id).single()).data?.note + ' | Rejected: ' + reason
                })
                .eq('id', id);
            
            if (error) throw error;
            
            showToast('❌ ট্রান্সফার বাতিল', 'info');
            await loadAllTransfers();
            await loadTransferStats();
        } catch(e) {
            showToast('❌ বাতিল ব্যর্থ: ' + e.message, 'error');
        }
    }
    
    function resetTransferFilters() {
        const fields = ['transferSearchInput', 'transferStatusFilter', 'transferTypeFilter', 'transferFromDate', 'transferToDate'];
        fields.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        loadAllTransfers();
    }
    
    function exportTransfersToCSV() {
        if (!allTransfersData || allTransfersData.length === 0) {
            showToast('কোনো ডেটা নেই', 'error');
            return;
        }
        
        const headers = ['তারিখ', 'ধরন', 'প্রেরক', 'গ্রহীতা', 'পরিমাণ', 'স্ট্যাটাস', 'ফান্ড', 'Transaction ID'];
        const rows = allTransfersData.map(t => [
            t.requested_at || '',
            t.transfer_type || '',
            `${t.sender_name} (${t.from_member_id})`,
            `${t.receiver_name} (${t.to_member_id})`,
            t.amount || 0,
            t.status || '',
            t.fund_type || '',
            t.transaction_id || ''
        ]);
        
        const csv = [
            headers.join(','),
            ...rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))
        ].join('\n');
        
        const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `transfers_${Date.now()}.csv`;
        link.click();
        URL.revokeObjectURL(url);
        
        showToast('✅ CSV ডাউনলোড সম্পন্ন', 'success');
    }
    
    // Search debounce
    let transferSearchTimeout;
    document.getElementById('transferSearchInput')?.addEventListener('input', function() {
        clearTimeout(transferSearchTimeout);
        transferSearchTimeout = setTimeout(() => loadAllTransfers(), 500);
    });
    
    document.getElementById('transferStatusFilter')?.addEventListener('change', loadAllTransfers);
    document.getElementById('transferTypeFilter')?.addEventListener('change', loadAllTransfers);
    
    // Auto load
    if (document.getElementById('tab-transfers')) {
        setTimeout(() => {
            loadAllTransfers();
            loadTransferStats();
        }, 1000);
    }
    
    window.loadAllTransfers = loadAllTransfers;
    window.loadTransferStats = loadTransferStats;
    window.approveTransfer = approveTransfer;
    window.rejectTransfer = rejectTransfer;
    window.viewTransferDetails = viewTransferDetails;
    window.resetTransferFilters = resetTransferFilters;
    window.exportTransfersToCSV = exportTransfersToCSV;
    
    console.log('✅ Admin Transfer Management loaded!');
