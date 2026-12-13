// TUKNBD Admin Events Module
// Classic script intentionally retained to preserve existing global handlers.
        // ============================================================
        // ===== EVENTS FUNCTIONS =====
        // ============================================================
        async function addEvent() {
            const title = document.getElementById('eventTitle').value.trim();
            const date = document.getElementById('eventDate').value;
            
            if (!title || !date) {
                showToast('শিরোনাম ও তারিখ দিন!', 'error');
                return;
            }
            
            const eventData = {
                title: title,
                description: document.getElementById('eventDescription').value.trim(),
                event_date: date,
                event_time: document.getElementById('eventTime').value || null,
                location: document.getElementById('eventLocation').value.trim(),
                venue: document.getElementById('eventVenue').value.trim(),
                status: document.getElementById('eventStatus').value,
                image_url: document.getElementById('eventImage').value.trim() || null,
                registration_link: document.getElementById('eventRegLink').value.trim() || null,
                max_participants: parseInt(document.getElementById('eventMaxParticipants').value) || 0,
                created_at: new Date().toISOString()
            };
            
            const client = initSupabaseClient();
            if (!client) {
                showToast('সার্ভার সংযোগ সমস্যা!', 'error');
                return;
            }
            
            try {
                const { error } = await client.from('events').insert([eventData]);
                if (error) throw error;
                
                showToast('✅ ইভেন্ট যোগ করা হয়েছে!', 'success');
                document.getElementById('addEventForm').reset();
                loadAllEventsAdmin();
            } catch(e) {
                console.error('Event add error:', e);
                showToast('❌ ইভেন্ট যোগ করতে সমস্যা! ' + (e.message || ''), 'error');
            }
        }
    
        async function loadAllEventsAdmin() {
            const container = document.getElementById('adminEventsList');
            if (!container) return;
            
            container.innerHTML = '<div class="text-center py-4"><div class="loading-spinner"></div><p class="text-gray-500 mt-2">লোড হচ্ছে...</p></div>';
            
            const client = initSupabaseClient();
            if (!client) {
                container.innerHTML = '<div class="text-center text-red-500 py-4">❌ সংযোগ সমস্যা!</div>';
                return;
            }
            
            try {
                const { data: events, error } = await client
                    .from('events')
                    .select('*')
                    .order('event_date', { ascending: false });
                
                if (error) throw error;
                
                if (!events || events.length === 0) {
                    container.innerHTML = '<div class="text-center text-gray-500 py-8"><i class="fas fa-calendar-alt text-4xl block mb-3 text-gray-300"></i><p>কোনো ইভেন্ট নেই</p></div>';
                    return;
                }
                
                container.innerHTML = events.map(event => {
                    const statusClass = event.status === 'upcoming' ? 'event-status-upcoming' : 
                                      event.status === 'ongoing' ? 'event-status-ongoing' : 
                                      event.status === 'completed' ? 'event-status-completed' : 
                                      'event-status-cancelled';
                    const statusLabel = event.status === 'upcoming' ? '⏳ আসন্ন' : 
                                      event.status === 'ongoing' ? '🟢 চলমান' : 
                                      event.status === 'completed' ? '✅ সমাপ্ত' : 
                                      '❌ বাতিল';
                    
                    const participantsText = event.current_participants !== undefined ? 
                        `👥 ${event.current_participants || 0}/${event.max_participants || '∞'} জন` : 
                        `👥 ${event.max_participants || '∞'} জন`;
                    
                    const dateStr = event.event_date ? new Date(event.event_date).toLocaleDateString('bn-BD', { year: 'numeric', month: 'long', day: 'numeric' }) : '-';
                    const timeStr = event.event_time ? `🕐 ${event.event_time}` : '';
                    const locationStr = event.location || event.venue || 'স্থান নির্ধারণ করা হয়নি';
                    
                    return `
                    <div class="event-card">
                        <div class="flex flex-wrap justify-between items-start gap-2">
                            <div class="flex-1 min-w-[200px]">
                                <div class="flex items-center gap-2 flex-wrap">
                                    <span class="font-bold text-gray-800 text-lg">${event.title}</span>
                                    <span class="event-status-badge ${statusClass}">${statusLabel}</span>
                                </div>
                                <p class="text-sm text-gray-600 mt-1">📅 ${dateStr} ${timeStr}</p>
                                <p class="text-sm text-gray-500">📍 ${locationStr}</p>
                                <p class="text-xs text-gray-400 mt-1">${participantsText}</p>
                                ${event.description ? `<p class="text-sm text-gray-600 mt-2 border-t pt-2">${event.description}</p>` : ''}
                                ${event.image_url ? `<img src="${event.image_url}" alt="${event.title}" class="mt-2 max-h-40 rounded-lg object-cover" onerror="this.style.display='none'">` : ''}
                                ${event.registration_link ? `<a href="${event.registration_link}" target="_blank" class="text-emerald-600 text-sm hover:underline mt-1 inline-block"><i class="fas fa-link mr-1"></i> রেজিস্ট্রেশন লিংক</a>` : ''}
                            </div>
                            <div class="flex gap-2 flex-wrap no-print">
                                <button onclick="editEvent('${event.id}')" class="btn btn-warning btn-sm"><i class="fas fa-edit"></i> সম্পাদনা</button>
                                <button onclick="deleteEvent('${event.id}')" class="btn btn-danger btn-sm"><i class="fas fa-trash"></i> ডিলিট</button>
                                <button onclick="viewEventParticipants('${event.id}')" class="btn btn-info btn-sm"><i class="fas fa-users"></i> অংশগ্রহণকারী</button>
                            </div>
                        </div>
                    </div>`;
                }).join('');
            } catch(e) {
                console.error('Load events error:', e);
                container.innerHTML = '<div class="text-center text-red-500 py-4">❌ ইভেন্ট লোড করতে সমস্যা!</div>';
            }
        }
    
        async function editEvent(eventId) {
            const client = initSupabaseClient();
            if (!client) {
                showToast('সংযোগ সমস্যা!', 'error');
                return;
            }
            
            try {
                const { data: event, error } = await client
                    .from('events')
                    .select('*')
                    .eq('id', eventId)
                    .single();
                
                if (error) throw error;
                if (!event) {
                    showToast('❌ ইভেন্ট পাওয়া যায়নি!', 'error');
                    return;
                }
                
                document.getElementById('editEventId').value = event.id;
                document.getElementById('editEventTitle').value = event.title || '';
                document.getElementById('editEventDescription').value = event.description || '';
                document.getElementById('editEventDate').value = event.event_date || '';
                document.getElementById('editEventTime').value = event.event_time || '';
                document.getElementById('editEventLocation').value = event.location || '';
                document.getElementById('editEventVenue').value = event.venue || '';
                document.getElementById('editEventStatus').value = event.status || 'upcoming';
                document.getElementById('editEventImage').value = event.image_url || '';
                document.getElementById('editEventRegLink').value = event.registration_link || '';
                document.getElementById('editEventMaxParticipants').value = event.max_participants || 0;
                
                document.getElementById('editEventModal').classList.add('active');
            } catch(e) {
                console.error('Edit load error:', e);
                showToast('❌ ইভেন্ট তথ্য লোড করতে সমস্যা!', 'error');
            }
        }
    
        document.getElementById('editEventForm')?.addEventListener('submit', async function(e) {
            e.preventDefault();
            const eventId = document.getElementById('editEventId').value;
            if (!eventId) {
                showToast('❌ ইভেন্ট আইডি পাওয়া যায়নি!', 'error');
                return;
            }
            
            const title = document.getElementById('editEventTitle').value.trim();
            const date = document.getElementById('editEventDate').value;
            
            if (!title || !date) {
                showToast('শিরোনাম ও তারিখ দিন!', 'error');
                return;
            }
            
            const updateData = {
                title: title,
                description: document.getElementById('editEventDescription').value.trim(),
                event_date: date,
                event_time: document.getElementById('editEventTime').value || null,
                location: document.getElementById('editEventLocation').value.trim(),
                venue: document.getElementById('editEventVenue').value.trim(),
                status: document.getElementById('editEventStatus').value,
                image_url: document.getElementById('editEventImage').value.trim() || null,
                registration_link: document.getElementById('editEventRegLink').value.trim() || null,
                max_participants: parseInt(document.getElementById('editEventMaxParticipants').value) || 0,
                updated_at: getBangladeshTime()
            };
            
            const client = initSupabaseClient();
            if (!client) {
                showToast('সংযোগ সমস্যা!', 'error');
                return;
            }
            
            try {
                const { error } = await client
                    .from('events')
                    .update(updateData)
                    .eq('id', eventId);
                
                if (error) throw error;
                
                showToast('✅ ইভেন্ট আপডেট করা হয়েছে!', 'success');
                closeEditEventModal();
                loadAllEventsAdmin();
            } catch(e) {
                console.error('Update error:', e);
                showToast('❌ ইভেন্ট আপডেট করতে সমস্যা!', 'error');
            }
        });
    
        async function deleteEvent(eventId) {
            if (!confirm('এই ইভেন্ট ডিলিট করবেন?')) return;
            
            const client = initSupabaseClient();
            if (!client) {
                showToast('সংযোগ সমস্যা!', 'error');
                return;
            }
            
            try {
                const { error } = await client.from('events').delete().eq('id', eventId);
                if (error) throw error;
                
                showToast('✅ ইভেন্ট ডিলিট করা হয়েছে!', 'success');
                loadAllEventsAdmin();
            } catch(e) {
                console.error('Delete error:', e);
                showToast('❌ ডিলিট ব্যর্থ!', 'error');
            }
        }
    
         function closeEditEventModal() {
            document.getElementById('editEventModal').classList.remove('active');
        }
    
