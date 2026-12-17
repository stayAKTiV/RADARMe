-- RADARMe Phase Three foundation
-- Migration: 0002_index_event_creator
-- Cover the events.created_by foreign key for admin/event-management queries.

create index if not exists events_created_by_idx
  on public.events (created_by);
