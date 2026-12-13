/* TUKNBD Admin Panel — Site Quick Links module. Extracted verbatim from the legacy script. */
let siteQuickLinksCache = [];

function escapeQuickLinkHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch]);
}

function resetSiteQuickLinkForm() {
    const form = document.getElementById('siteQuickLinkForm');
    if (form) form.reset();
    const id = document.getElementById('siteQuickLinkId');
    if (id) id.value = '';
    const icon = document.getElementById('siteQuickLinkIcon');
    if (icon) icon.value = 'fa-link';
    const category = document.getElementById('siteQuickLinkCategory');
    if (category) category.value = 'অন্যান্য';
    const order = document.getElementById('siteQuickLinkOrder');
    if (order) order.value = '0';
    const active = document.getElementById('siteQuickLinkActive');
    if (active) active.checked = true;
    const title = document.getElementById('siteQuickLinkFormTitle');
    if (title) title.textContent = 'নতুন লিংক যোগ করুন';
    const message = document.getElementById('siteQuickLinkFormMessage');
    if (message) message.textContent = '';
}

async function loadSiteQuickLinks() {
    if (!isSuperAdmin()) {
        showToast('⛔ শুধু সুপার অ্যাডমিন এই ফিচার ব্যবহার করতে পারবেন।', 'error');
        return;
    }
    const client = initSupabaseClient();
    const list = document.getElementById('siteQuickLinksList');
    const count = document.getElementById('siteQuickLinkCount');
    if (!client || !list) {
        if (list) list.textContent = 'Supabase সংযোগ পাওয়া যায়নি।';
        return;
    }
    list.textContent = 'লিংকগুলো লোড হচ্ছে...';
    try {
        const { data, error } = await client
            .from('site_quick_links')
            .select('id,title,url,icon,category,sort_order,is_active,created_at')
            .order('category', { ascending: true })
            .order('sort_order', { ascending: true })
            .order('id', { ascending: true });
        if (error) throw error;
        siteQuickLinksCache = data || [];
        if (count) count.textContent = siteQuickLinksCache.length + 'টি লিংক';
        if (!siteQuickLinksCache.length) {
            list.innerHTML = '<div class="text-center text-gray-500 border rounded-lg p-8"><i class="fas fa-link text-3xl mb-2"></i><p>এখনো কোনো Quick Link যোগ করা হয়নি।</p></div>';
            return;
        }
        list.innerHTML = siteQuickLinksCache.map(item => {
            const safeIcon = /^fa-[a-z0-9-]+$/.test(item.icon || '') ? item.icon : 'fa-link';
            return `
                <div class="border rounded-lg p-3 flex flex-col md:flex-row md:items-center gap-3">
                    <div class="flex-1 min-w-0">
                        <div class="font-semibold text-gray-800 break-words"><i class="fas ${safeIcon} mr-2 text-emerald-600"></i>${escapeQuickLinkHtml(item.title)}</div>
                        <a class="text-sm text-blue-600 break-all hover:underline" href="${escapeQuickLinkHtml(item.url)}" target="_blank" rel="noopener noreferrer">${escapeQuickLinkHtml(item.url)}</a>
                        <div class="text-xs text-gray-500 mt-1">ক্যাটাগরি: ${escapeQuickLinkHtml(item.category)} · ক্রম: ${Number(item.sort_order) || 0} · ID: ${item.id}</div>
                    </div>
                    <div class="flex items-center gap-2 flex-wrap">
                        <span class="text-xs px-2 py-1 rounded ${item.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-600'}">${item.is_active ? 'সক্রিয়' : 'নিষ্ক্রিয়'}</span>
                        <button type="button" class="btn btn-info btn-sm" onclick="editSiteQuickLink(${Number(item.id)})"><i class="fas fa-edit mr-1"></i> এডিট</button>
                        <button type="button" class="btn btn-warning btn-sm" onclick="toggleSiteQuickLink(${Number(item.id)})">${item.is_active ? 'নিষ্ক্রিয়' : 'সক্রিয়'}</button>
                        <button type="button" class="btn btn-danger btn-sm" onclick="deleteSiteQuickLink(${Number(item.id)})"><i class="fas fa-trash mr-1"></i> মুছুন</button>
                    </div>
                </div>`;
        }).join('');
    } catch (error) {
        console.error('Quick Links load error:', error);
        list.textContent = 'Quick Links লোড করা যায়নি: ' + (error.message || 'অজানা সমস্যা');
        if (count) count.textContent = 'লোড ব্যর্থ';
    }
}

function editSiteQuickLink(id) {
    if (!isSuperAdmin()) return showToast('⛔ অনুমতি নেই।', 'error');
    const item = siteQuickLinksCache.find(row => Number(row.id) === Number(id));
    if (!item) return showToast('লিংকটি পাওয়া যায়নি। রিফ্রেশ করে চেষ্টা করুন।', 'error');
    document.getElementById('siteQuickLinkId').value = item.id;
    document.getElementById('siteQuickLinkTitle').value = item.title || '';
    document.getElementById('siteQuickLinkUrl').value = item.url || '';
    document.getElementById('siteQuickLinkIcon').value = item.icon || 'fa-link';
    document.getElementById('siteQuickLinkCategory').value = item.category || 'অন্যান্য';
    document.getElementById('siteQuickLinkOrder').value = Number(item.sort_order) || 0;
    document.getElementById('siteQuickLinkActive').checked = item.is_active === true;
    document.getElementById('siteQuickLinkFormTitle').textContent = 'লিংক সম্পাদনা করুন — ID ' + item.id;
    document.getElementById('siteQuickLinkFormMessage').textContent = 'পরিবর্তন করে সংরক্ষণ করুন।';
    document.getElementById('siteQuickLinkForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function toggleSiteQuickLink(id) {
    if (!isSuperAdmin()) return showToast('⛔ অনুমতি নেই।', 'error');
    const item = siteQuickLinksCache.find(row => Number(row.id) === Number(id));
    if (!item) return;
    const client = initSupabaseClient();
    try {
        const { error } = await client.from('site_quick_links')
            .update({ is_active: !item.is_active }).eq('id', id);
        if (error) throw error;
        showToast(item.is_active ? 'লিংক নিষ্ক্রিয় করা হয়েছে।' : 'লিংক সক্রিয় করা হয়েছে।', 'success');
        await loadSiteQuickLinks();
    } catch (error) {
        console.error('Quick Link toggle error:', error);
        showToast('অবস্থা পরিবর্তন করা যায়নি: ' + (error.message || ''), 'error');
    }
}

async function deleteSiteQuickLink(id) {
    if (!isSuperAdmin()) return showToast('⛔ অনুমতি নেই।', 'error');
    const item = siteQuickLinksCache.find(row => Number(row.id) === Number(id));
    if (!item || !confirm('“' + item.title + '” লিংকটি স্থায়ীভাবে মুছে ফেলবেন?')) return;
    const client = initSupabaseClient();
    try {
        const { error } = await client.from('site_quick_links').delete().eq('id', id);
        if (error) throw error;
        showToast('লিংক মুছে ফেলা হয়েছে।', 'success');
        await loadSiteQuickLinks();
        if (Number(document.getElementById('siteQuickLinkId')?.value) === Number(id)) resetSiteQuickLinkForm();
    } catch (error) {
        console.error('Quick Link delete error:', error);
        showToast('লিংক মুছতে সমস্যা হয়েছে: ' + (error.message || ''), 'error');
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('siteQuickLinkForm');
    if (!form) return;
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!isSuperAdmin()) return showToast('⛔ শুধু সুপার অ্যাডমিন সংরক্ষণ করতে পারবেন।', 'error');
        const client = initSupabaseClient();
        if (!client) return showToast('Supabase সংযোগ পাওয়া যায়নি।', 'error');
        const title = document.getElementById('siteQuickLinkTitle').value.trim();
        const rawUrl = document.getElementById('siteQuickLinkUrl').value.trim();
        const icon = document.getElementById('siteQuickLinkIcon').value.trim() || 'fa-link';
        const category = document.getElementById('siteQuickLinkCategory').value.trim() || 'অন্যান্য';
        let parsedUrl;
        try { parsedUrl = new URL(rawUrl); } catch (_) {
            return showToast('সঠিক URL দিন (https:// বা http:// সহ)।', 'error');
        }
        if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
            return showToast('শুধু HTTP বা HTTPS লিংক গ্রহণযোগ্য।', 'error');
        }
        if (!title || title.length > 80 || rawUrl.length > 500 || category.length > 80) {
            return showToast('নাম, URL বা ক্যাটাগরির দৈর্ঘ্য যাচাই করুন।', 'error');
        }
        if (!/^fa-[a-z0-9-]+$/.test(icon)) return showToast('আইকন fa-link ধরনের বৈধ Font Awesome class হতে হবে।', 'error');
        const id = document.getElementById('siteQuickLinkId').value;
        const payload = {
            title, url: parsedUrl.href, icon, category,
            sort_order: Number.parseInt(document.getElementById('siteQuickLinkOrder').value, 10) || 0,
            is_active: document.getElementById('siteQuickLinkActive').checked
        };
        const button = document.getElementById('siteQuickLinkSaveBtn');
        button.disabled = true;
        try {
            const query = id
                ? client.from('site_quick_links').update(payload).eq('id', Number(id))
                : client.from('site_quick_links').insert(payload);
            const { error } = await query;
            if (error) throw error;
            showToast(id ? 'Quick Link আপডেট হয়েছে।' : 'নতুন Quick Link যোগ হয়েছে।', 'success');
            resetSiteQuickLinkForm();
            await loadSiteQuickLinks();
        } catch (error) {
            console.error('Quick Link save error:', error);
            showToast('সংরক্ষণ করা যায়নি: ' + (error.message || 'অজানা সমস্যা'), 'error');
        } finally {
            button.disabled = false;
        }
    });
});

// গ্লোবাল ব্যবহার
window.loadSiteQuickLinks = loadSiteQuickLinks;
window.editSiteQuickLink = editSiteQuickLink;
window.toggleSiteQuickLink = toggleSiteQuickLink;
window.deleteSiteQuickLink = deleteSiteQuickLink;
window.resetSiteQuickLinkForm = resetSiteQuickLinkForm;

