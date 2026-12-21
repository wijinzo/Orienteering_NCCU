-- Apply after late-names.sql. Existing captains, progress and solo teams stay intact.
begin;
create or replace function public.team_action(p_activity text, p_player uuid, p_action text, p_payload jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
 t public.teams%rowtype; s jsonb; m jsonb; members jsonb; winners jsonb;
 team_id uuid; player_code text; candidate text; winner_count integer; highest integer;
begin
 -- Serialize same-player joins; row lock below serializes all changes in one team.
 select p.player_code into player_code from public.players p where p.id=p_player and p.activity_id=p_activity for update;
 if not found then return jsonb_build_object('error','找不到玩家。'); end if;
 select tm.team_id into team_id from public.team_members tm where tm.player_id=p_player;
 if p_action='join' then
   if team_id is not null then return jsonb_build_object('error','你已加入隊伍，請重新整理。'); end if;
   if coalesce(p_payload->>'code','') !~ '^[A-Z0-9_-]{1,20}$' then return jsonb_build_object('error','隊伍代碼格式錯誤。'); end if;
   insert into public.teams(activity_id,code) values(p_activity,p_payload->>'code') on conflict do nothing;
   select * into t from public.teams where activity_id=p_activity and code=p_payload->>'code' for update;
   team_id:=t.id; s:=t.state;
   if (select count(*) from public.team_members tm where tm.team_id=t.id)>=6 then
     return jsonb_build_object('error','這組已滿 6 人，請選擇其他組別。','code','TEAM_FULL');
   end if;
   insert into public.team_members values(p_player,team_id);
   if s->>'phase'='lobby' then
     select coalesce(jsonb_agg(value || '{"ready":false}'), '[]') into members from jsonb_array_elements(s->'members');
     s:=jsonb_set(s,'{members}',members);
   end if;
   s:=jsonb_set(s,'{members}',(s->'members') || jsonb_build_array(jsonb_build_object('id',p_player,'code',player_code,'ready',false)));
 elsif team_id is null then
   return jsonb_build_object('team',null);
 else
   select * into t from public.teams where id=team_id and activity_id=p_activity for update;
   s:=t.state;
 end if;

 if p_action='name' then
   if s->>'phase'<>'lobby' and exists(select 1 from jsonb_array_elements(s->'members') where value->>'id'=p_player::text and length(trim(value->>'name'))>0) then return jsonb_build_object('error','投票開始後不能修改已儲存的名字。'); end if;
   if coalesce(length(trim(p_payload->>'name')),0) not between 1 and 20 then return jsonb_build_object('error','請輸入 1～20 字的冒險者名字。'); end if;
   select jsonb_agg(case when value->>'id'=p_player::text then value || jsonb_build_object('name',trim(p_payload->>'name')) || (case when s->>'phase'='lobby' then '{"ready":false}'::jsonb else '{}'::jsonb end) else value end) into members from jsonb_array_elements(s->'members');
   s:=jsonb_set(s,'{members}',members);
 elsif p_action='ready' then
   if s->>'phase'<>'lobby' then return jsonb_build_object('error','投票已開始，請更新隊伍狀態。'); end if;
   if p_payload->>'ready'='true' and jsonb_array_length(s->'members') not between 3 and 6 then
     return jsonb_build_object('error','團隊需有 3～6 人才能準備出發。','code','TEAM_SIZE');
   end if;
   if jsonb_typeof(p_payload->'ready') is distinct from 'boolean' then return jsonb_build_object('error','準備狀態格式錯誤。'); end if;
   if p_payload->>'ready'='true' and not exists(select 1 from jsonb_array_elements(s->'members') where value->>'id'=p_player::text and length(trim(value->>'name')) between 1 and 20) then return jsonb_build_object('error','請先儲存冒險者名字，再準備出發。'); end if;
   select jsonb_agg(case when value->>'id'=p_player::text then jsonb_set(value,'{ready}',p_payload->'ready') else value end) into members from jsonb_array_elements(s->'members');
   s:=jsonb_set(s,'{members}',members);
   if not exists(select 1 from jsonb_array_elements(members) where value->>'ready'<>'true') then
     select jsonb_agg(value->'id') into m from jsonb_array_elements(members);
     s:=s || jsonb_build_object('phase','voting','round',(s->>'round')::integer+1,'electors',m,'candidates',m,'votes','{}'::jsonb);
   end if;
 elsif p_action='vote' then
   if jsonb_array_length(s->'members') not between 3 and 6 then
     return jsonb_build_object('error','團隊需有 3～6 人才能選隊長。','code','TEAM_SIZE');
   end if;
   candidate:=p_payload->>'candidate';
   if s->>'phase'<>'voting' or (p_payload->>'round')::integer<>(s->>'round')::integer then return jsonb_build_object('error','本輪投票已更新，請重新選擇。'); end if;
   if not (s->'electors' ? p_player::text) or not (s->'candidates' ? candidate) then return jsonb_build_object('error','不在本輪投票名單內。'); end if;
   if s->'votes' ? p_player::text then return jsonb_build_object('error','本輪已投票，不能重複送出。'); end if;
   s:=jsonb_set(s,array['votes',p_player::text],to_jsonb(candidate));
   if (select count(*) from jsonb_each(s->'votes'))=jsonb_array_length(s->'electors') then
     select max(n) into highest from (select count(*) n from jsonb_each_text(s->'votes') group by value) counts;
     select jsonb_agg(to_jsonb(v)) into winners from (select value v from jsonb_each_text(s->'votes') group by value having count(*)=highest) counts;
     winner_count:=jsonb_array_length(winners);
     if winner_count=1 then s:=s || jsonb_build_object('phase','elected','leader_id',winners->>0);
     else s:=s || jsonb_build_object('round',(s->>'round')::integer+1,'candidates',winners,'votes','{}'::jsonb); end if;
   end if;
 elsif p_action not in ('get','join') then return jsonb_build_object('error','不支援此操作。');
 end if;
 update public.teams set state=s where id=team_id;
 -- Never send the ballot map to clients. Only participation and own selection are visible.
 return jsonb_build_object('team',(s-'votes') || jsonb_build_object('id',team_id,'code',t.code,
   'voted_count',(select count(*) from jsonb_each(s->'votes')),
   'voted_ids',(select coalesce(jsonb_agg(key),'[]') from jsonb_each(s->'votes')),
   'my_vote',s->'votes'->p_player::text));
end;
$$;
revoke all on function public.team_action(text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.team_action(text,uuid,text,jsonb) to service_role;
create or replace function public.register_team_player(p_activity text,p_team_number integer,p_device_hash text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 v_player_id uuid; number integer; result jsonb; team_result jsonb; code text; existing_code text;
begin
 if p_team_number is null or p_team_number not between 1 and 10 or coalesce(p_device_hash,'') !~ '^[a-f0-9]{64}$' then
  return jsonb_build_object('error','請選擇第 1～10 組。');
 end if;
 -- Serialize retries from one browser before allocating a number.
 perform pg_advisory_xact_lock(hashtextextended(p_activity || ':' || p_device_hash,0));
 select d.player_id into v_player_id from public.player_devices d where d.activity_id=p_activity and d.device_hash=p_device_hash;
 code:=lpad(p_team_number::text,2,'0');
 if v_player_id is not null then
  select t.code into existing_code from public.team_members m join public.teams t on t.id=m.team_id where m.player_id=v_player_id;
  if existing_code is distinct from code then return jsonb_build_object('error','此裝置已加入第 ' || existing_code || ' 組，請回到原隊伍繼續。'); end if;
  select jsonb_build_object('player',to_jsonb(p),'progress',to_jsonb(g)-'player_id') into result from public.players p join public.player_progress g on g.player_id=p.id where p.id=v_player_id;
 else
  insert into public.team_player_counters(activity_id,team_number) values(p_activity,p_team_number) on conflict do nothing;
  -- The counter row stays locked until player and team membership both exist.
  loop
   update public.team_player_counters set last_number=last_number+1 where activity_id=p_activity and team_number=p_team_number returning last_number into number;
   exit when not exists(select 1 from public.players where activity_id=p_activity and player_code=code || '-' || lpad(number::text,greatest(3,length(number::text)),'0'));
  end loop;
  result:=public.login_player(p_activity,code || '-' || lpad(number::text,greatest(3,length(number::text)),'0'));
  v_player_id:=(result->'player'->>'id')::uuid;
  insert into public.player_devices values(p_activity,p_device_hash,v_player_id);
  team_result:=public.team_action(p_activity,v_player_id,'join',jsonb_build_object('code',code));
  -- Roll back the allocation, progress and device binding if the last seat was taken.
  if team_result->>'code'='TEAM_FULL' then raise sqlstate 'PT006';end if;
  if team_result ? 'error' then raise exception 'Unable to join selected team'; end if;
 end if;
 team_result:=public.team_action(p_activity,v_player_id,'get');
 return result || team_result;
exception when sqlstate 'PT006' then
 return team_result;
end;
$$;
revoke all on function public.register_team_player(text,integer,text) from public,anon,authenticated;
grant execute on function public.register_team_player(text,integer,text) to service_role;

-- Both player departures and admin removals write the roster under the team lock.
create or replace function public.guard_election_size() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.state->>'phase'='voting' and jsonb_array_length(new.state->'members') not between 3 and 6 then
  new.state:=new.state||jsonb_build_object('phase','lobby','leader_id',null,
    'electors','[]'::jsonb,'candidates','[]'::jsonb,'votes','{}'::jsonb,
    'round',(old.state->>'round')::integer,
    'members',(select coalesce(jsonb_agg(m||'{"ready":false}'::jsonb),'[]'::jsonb)
               from jsonb_array_elements(new.state->'members') m));
 end if;
 return new;
end;$$;
revoke all on function public.guard_election_size() from public,anon,authenticated;
drop trigger if exists guard_election_size on public.teams;
create trigger guard_election_size before update of state on public.teams
 for each row when (new.state->>'phase'='voting') execute function public.guard_election_size();
-- Return only incomplete, invalid elections to the lobby on upgrade.
update public.teams set state=state where state->>'phase'='voting' and jsonb_array_length(state->'members') not between 3 and 6;
commit;
