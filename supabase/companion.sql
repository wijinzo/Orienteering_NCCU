-- Apply after team-checkpoint.sql and story-votes.sql. Safe to reapply.
begin;
-- Preserve the installed versions (including recovery/achievement changes).
-- Change only the legacy first-entry guard. Fail the migration on an unknown definition.
do $upgrade$
declare name text; source text; patched text;
begin
 foreach name in array array['checkpoint1','checkpoint2','checkpoint3','checkpoint4','checkpoint5','checkpoint7','checkpoint9','checkpoint10','checkpoint11','checkpoint12','checkpoint13','detour'] loop
  source:=pg_get_functiondef(('public.'||name||'_action(text,uuid,text,jsonb)')::regprocedure);
  if position('confirmed_arrival' in source)>0 then continue;end if;
  if name='checkpoint1' then
   patched:=replace(source,'elsif r.id is not null and (p_payload->>''checkpoint'')::integer=1',
    'elsif (r.id is not null or p_payload->>''confirmed_arrival''=''true'') and (p_payload->>''checkpoint'')::integer=1');
  elsif name='detour' then
   patched:=replace(source,'if not (p_payload ? ''code_hash'') then','if not (p_payload ? ''code_hash'') and p_payload->>''confirmed_arrival'' is distinct from ''true'' then');
   patched:=replace(patched,'隊長掃碼','隊長確認抵達後');
  else
   patched:=replace(source,'elsif r.id is null then return jsonb_build_object(''error'',''請掃描地點',
    'elsif r.id is null and p_payload->>''confirmed_arrival'' is distinct from ''true'' then return jsonb_build_object(''error'',''請掃描地點');
  end if;
  if position('confirmed_arrival' in patched)=0 then raise exception 'Unknown arrival guard in %',name;end if;
  execute patched;
 end loop;
end;$upgrade$;
create table if not exists public.journey_calls(
 team_id uuid references public.teams on delete cascade, milestone int check(milestone in(1,3,5)),
 snapshot jsonb not null, created_at timestamptz default now(), historical boolean default false,
 primary key(team_id,milestone));
create table if not exists public.call_receipts(
 team_id uuid, milestone int, player_id uuid references public.players on delete cascade,
 status text not null, prompted_at timestamptz default now(),
 primary key(team_id,milestone,player_id), foreign key(team_id,milestone) references public.journey_calls on delete cascade);
create table if not exists public.private_chat(
 team_id uuid references public.teams on delete cascade, player_id uuid references public.players on delete cascade,
 request_id uuid, message text not null check(length(message) between 1 and 200), reply text,
 milestone int, created_at timestamptz default clock_timestamp(), lease uuid, expires timestamptz,
 primary key(team_id,player_id,request_id),foreign key(team_id,milestone) references public.journey_calls on delete cascade);
create index if not exists private_chat_recent on public.private_chat(team_id,player_id,created_at desc);
create table if not exists public.story_suggestions(
 id uuid primary key default gen_random_uuid(),team_id uuid references public.teams on delete cascade, player_id uuid references public.players on delete cascade,
 run_id uuid not null, checkpoint int not null, round int not null, message text not null, choice text not null,
 ballot_id uuid unique references public.story_ballots on delete cascade, claimed_at timestamptz, reply text,
 unique(team_id,player_id,run_id,round));
alter table public.journey_calls enable row level security;
alter table public.call_receipts enable row level security;
alter table public.private_chat enable row level security;
alter table public.story_suggestions enable row level security;
revoke all on public.journey_calls,public.call_receipts,public.private_chat,public.story_suggestions from public,anon,authenticated;
grant select,insert,update on public.journey_calls,public.call_receipts,public.private_chat,public.story_suggestions to service_role;

create or replace function public.record_milestones() returns trigger language plpgsql set search_path='' as $$
begin
 insert into public.journey_calls(team_id,milestone,snapshot)
 select new.team_id,n,new.completed_checkpoints from unnest(array[1,3,5]) n
 where n <= (select count(*) from unnest(array['11','13','9','12','7']) k where new.completed_checkpoints ? k)
 on conflict do nothing;
 return new;
end;$$;
drop trigger if exists record_milestones on public.team_game_progress;
create trigger record_milestones after insert or update of completed_checkpoints on public.team_game_progress
 for each row execute function public.record_milestones();
insert into public.journey_calls(team_id,milestone,snapshot,historical)
 select team_id,n,completed_checkpoints,true from public.team_game_progress cross join unnest(array[1,3,5]) n
 where n <= (select count(*) from unnest(array['11','13','9','12','7']) k where completed_checkpoints ? k)
 on conflict do nothing;

create or replace function public.companion_action(p_activity text,p_player uuid,p_action text,p_payload jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
 t public.teams%rowtype; a public.team_current_checkpoint%rowtype; s public.story_suggestions%rowtype;
 c public.private_chat%rowtype; n int:=(p_payload->>'milestone')::int; k uuid:=(p_payload->>'request_id')::uuid;
 history jsonb; done jsonb; calls jsonb; r jsonb; prompted boolean:=false;
 stale jsonb:='{"error":"目前任務或投票已更新，請重新確認。"}';
begin
 select q.* into t from public.teams q join public.team_members m on q.id=m.team_id join public.players p on m.player_id=p.id
 where p.id=p_player and p.activity_id=p_activity and q.state->>'phase'='elected' for update of q;
 if not found then return '{"error":"請先完成組隊。"}';end if;
 select * into a from public.team_current_checkpoint where team_id=t.id;
 select completed_checkpoints into done from public.team_game_progress where team_id=t.id;
 if p_action in ('check','preview') then
  if t.state->>'leader_id' is distinct from p_player::text or a.run_id::text is distinct from p_payload->>'run_id'
   or a.checkpoint not in(3,7,13) or a.checkpoint is distinct from (p_payload->>'checkpoint')::int then return stale;end if;
  r:=public.story_game_action(p_activity,p_player,a.checkpoint,'get','{}')->'run';
  if r->>'vote_slot' is distinct from 'intro' or r->>'vote_round' is distinct from p_payload->>'vote_round'
    or r#>>'{ballot,phase}'='open' then return stale;end if;
  if p_action='check' then return '{}';end if;
  if not ((case when a.checkpoint=3 then '["egg","care"]' else '["help","tease"]' end)::jsonb ? (p_payload->>'choice')) then return stale;end if;
  insert into public.story_suggestions(team_id,player_id,run_id,checkpoint,round,message,choice)
  values(t.id,p_player,a.run_id,a.checkpoint,(r->>'vote_round')::int,p_payload->>'message',p_payload->>'choice')
  on conflict(team_id,player_id,run_id,round) do update set id=gen_random_uuid(),message=excluded.message,choice=excluded.choice
  where public.story_suggestions.ballot_id is null returning * into s;
  if not found then return stale;end if;
  return jsonb_build_object('suggestion',s.id,'choice',s.choice);
 elsif p_action='reply' then
  update public.story_suggestions set reply=p_payload->>'reply' where team_id=t.id and id=(p_payload->>'id')::uuid and claimed_at is not null and reply is null;
  return '{}';
 elsif p_action='prompt' then
  if not exists(select 1 from public.call_receipts where team_id=t.id and player_id=p_player and milestone=n) and n=(select max(milestone) from public.journey_calls where team_id=t.id and not historical)
    and (a.run_id is null or done ? a.checkpoint::text) then
   insert into public.call_receipts(team_id,milestone,player_id,status)
    select t.id,milestone,p_player,'missed' from public.journey_calls where team_id=t.id and milestone<=n and not historical
    on conflict do nothing;
   prompted:=found;
  end if;
  return jsonb_build_object('prompted',prompted);
 elsif p_action in ('answered','skipped') then
  insert into public.call_receipts(team_id,milestone,player_id,status)
   select t.id,n,p_player,p_action from public.journey_calls where team_id=t.id and milestone=n
   on conflict(team_id,milestone,player_id) do update set status=excluded.status where public.call_receipts.status<>'answered';
  return '{}';
 elsif p_action='finish' then
  update public.private_chat set reply=p_payload->>'reply',lease=null,expires=null
   where team_id=t.id and player_id=p_player and request_id=k and lease=(p_payload->>'lease')::uuid;
  if not found then return stale;end if;
  return '{}';
 elsif p_action='send' then
  select * into c from public.private_chat where team_id=t.id and player_id=p_player and request_id=k;
  if found then
   if c.message<>p_payload->>'message' or c.milestone is distinct from n then return stale;end if;
   if c.reply is not null then return jsonb_build_object('reply',c.reply);end if;
  end if;
  if exists(select 1 from public.private_chat where team_id=t.id and player_id=p_player and expires>now()) then return '{"error":"奶龍正在回覆上一則訊息。"}';end if;
  if n is not null and not exists(select 1 from public.journey_calls where team_id=t.id and milestone=n) then return stale;end if;
  insert into public.private_chat(team_id,player_id,request_id,message,milestone,lease,expires)
   values(t.id,p_player,k,p_payload->>'message',n,gen_random_uuid(),now()+interval '45 seconds')
   on conflict(team_id,player_id,request_id) do update set lease=excluded.lease,expires=excluded.expires returning * into c;
 elsif p_action not in ('history','calls') then return stale;
 end if;
 if p_action<>'calls' then
 select coalesce(jsonb_agg(h order by created_at),'[]') into history from
  (select message,reply,request_id,milestone,created_at,coalesce(expires>now(),false) pending from public.private_chat
   where team_id=t.id and player_id=p_player order by created_at desc limit 100) h;
 end if;
 if p_action='send' then
  return jsonb_build_object('lease',c.lease,'history',history,'done',done,'active',a.checkpoint,
   'snapshot',(select snapshot from public.journey_calls where team_id=t.id and milestone=n),
   'choices',(select jsonb_agg(jsonb_build_object('place',b.checkpoint,'choice',b.result,'words',u.message))
    from public.story_ballots b left join public.story_suggestions u on u.ballot_id=b.id and u.choice=b.result
    where b.team_id=t.id and b.phase='settled' and b.slot='intro'));
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('milestone',j.milestone,'status',coalesce(x.status,case when historical then 'archive' else 'new' end)) order by j.milestone desc),'[]')
 into calls from public.journey_calls j left join public.call_receipts x on x.team_id=j.team_id and x.milestone=j.milestone and x.player_id=p_player where j.team_id=t.id;
 return jsonb_build_object('calls',calls,'history',history);
end;$$;

create or replace function public.extended_game_action(p_activity text,p_player uuid,p_checkpoint integer,p_action text,p_payload jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare s public.story_suggestions%rowtype; d jsonb; r jsonb; bid uuid; tid uuid;
begin
 if p_action='enter' and p_payload ? 'checkpoint' and not(p_payload ? 'code_hash') then
  if p_checkpoint is distinct from (p_payload->>'checkpoint')::int then return '{"error":"地點不符。"}';end if;
  p_payload:=p_payload||'{"confirmed_arrival":true}'::jsonb;
 end if;
 if p_action='choose' and p_payload ? 'suggestion' then
  select q.id into tid from public.teams q join public.team_current_checkpoint a on a.team_id=q.id
   where q.state->>'leader_id'=p_player::text and a.run_id::text=p_payload->>'run_id' and a.checkpoint=p_checkpoint for update of q;
  select * into s from public.story_suggestions where id::text=p_payload->>'suggestion' and team_id=tid and player_id=p_player
    and run_id::text=p_payload->>'run_id' and round::text=p_payload->>'vote_round' and choice=p_payload->>'choice' and ballot_id is null;
  if not found or exists(select 1 from public.story_ballots where run_id=s.run_id and slot='intro' and phase<>'waiting')
   then return '{"error":"這段回覆已失效，請重新確認。"}';end if;
 end if;
 d:=public.team_game_action(p_activity,p_player,p_checkpoint,p_action,p_payload);
 r:=d->'run';
 if d ? 'error' or coalesce((r->>'checkpoint')::int,0) not in(3,7,13) then return d;end if;
 bid:=coalesce(r#>>'{ballot,id}',r#>>'{choice_result,id}')::uuid;
 if bid is null then return d;end if;
 if s.id is not null then update public.story_suggestions set ballot_id=bid where id=s.id;end if;
 select * into s from public.story_suggestions where ballot_id=bid for update;
 if not found then return d;end if;
 if r#>>'{ballot,id}' is not null or r#>>'{choice_result,choice}'=s.choice then
  r:=r||jsonb_build_object('custom',jsonb_build_object('choice',s.choice,'message',s.message,'reply',s.reply));
  if r#>>'{choice_result,choice}'=s.choice and s.claimed_at is null then
   update public.story_suggestions set claimed_at=clock_timestamp() where id=s.id;
   d:=d||jsonb_build_object('generate_reply',s.id);
  elsif s.claimed_at>now()-interval '12 seconds' and s.reply is null then
   r:=r||'{"awaiting_reply":true}'::jsonb;
  end if;
 end if;
 return d||jsonb_build_object('run',r);
end;$$;
revoke all on function public.record_milestones(),public.companion_action(text,uuid,text,jsonb),public.extended_game_action(text,uuid,integer,text,jsonb) from public,anon,authenticated;
grant execute on function public.record_milestones(),public.companion_action(text,uuid,text,jsonb),public.extended_game_action(text,uuid,integer,text,jsonb) to service_role;
commit;
