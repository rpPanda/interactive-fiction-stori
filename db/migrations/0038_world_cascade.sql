-- World-owned records are removed with their world. Model calls are the exception:
-- retain them as cost/audit records, but detach them from a deleted builder run.
alter table author_story drop constraint author_story_world_id_fkey;
alter table author_story add constraint author_story_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table build_job drop constraint build_job_world_id_fkey;
alter table build_job add constraint build_job_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table builder_run drop constraint builder_run_world_id_fkey;
alter table builder_run add constraint builder_run_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table entity drop constraint entity_world_id_fkey;
alter table entity add constraint entity_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table operation drop constraint operation_world_id_fkey;
alter table operation add constraint operation_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table projection_state drop constraint projection_state_world_id_fkey;
alter table projection_state add constraint projection_state_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table proposal drop constraint proposal_world_id_fkey;
alter table proposal add constraint proposal_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table reader_world drop constraint reader_world_world_id_fkey;
alter table reader_world add constraint reader_world_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table relationship_interaction drop constraint relationship_interaction_world_id_fkey;
alter table relationship_interaction add constraint relationship_interaction_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table report drop constraint report_world_id_fkey;
alter table report add constraint report_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table sample_check drop constraint sample_check_world_id_fkey;
alter table sample_check add constraint sample_check_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table story drop constraint story_world_id_fkey;
alter table story add constraint story_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table story_plan_pool drop constraint story_plan_pool_world_id_fkey;
alter table story_plan_pool add constraint story_plan_pool_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table world_derived drop constraint world_derived_world_id_fkey;
alter table world_derived add constraint world_derived_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table world_event drop constraint world_event_world_id_fkey;
alter table world_event add constraint world_event_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table world_fact drop constraint world_fact_world_id_fkey;
alter table world_fact add constraint world_fact_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table world_knowledge drop constraint world_knowledge_world_id_fkey;
alter table world_knowledge add constraint world_knowledge_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table world_link drop constraint world_link_world_id_fkey;
alter table world_link add constraint world_link_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table world_profile drop constraint world_profile_world_id_fkey;
alter table world_profile add constraint world_profile_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table world_rule drop constraint world_rule_world_id_fkey;
alter table world_rule add constraint world_rule_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table world_snapshot drop constraint world_snapshot_world_id_fkey;
alter table world_snapshot add constraint world_snapshot_world_id_fkey foreign key (world_id) references world (id) on delete cascade;
alter table world_source drop constraint world_source_world_id_fkey;
alter table world_source add constraint world_source_world_id_fkey foreign key (world_id) references world (id) on delete cascade;

-- Cascade through world-owned relations, but keep the model-call audit trail.
alter table model_call drop constraint model_call_run_id_fkey;
alter table model_call add constraint model_call_run_id_fkey foreign key (run_id) references builder_run (id) on delete set null;
alter table proposal drop constraint proposal_run_id_fkey;
alter table proposal add constraint proposal_run_id_fkey foreign key (run_id) references builder_run (id) on delete cascade;
alter table operation drop constraint operation_proposal_id_fkey;
alter table operation add constraint operation_proposal_id_fkey foreign key (proposal_id) references proposal (id) on delete cascade;

alter table entity_alias drop constraint entity_alias_world_id_entity_id_fkey;
alter table entity_alias add constraint entity_alias_world_id_entity_id_fkey foreign key (world_id, entity_id) references entity (world_id, id) on delete cascade;
alter table entity_mention drop constraint entity_mention_world_id_entity_id_fkey;
alter table entity_mention add constraint entity_mention_world_id_entity_id_fkey foreign key (world_id, entity_id) references entity (world_id, id) on delete cascade;
alter table relationship_interaction drop constraint relationship_interaction_world_id_from_id_fkey;
alter table relationship_interaction add constraint relationship_interaction_world_id_from_id_fkey foreign key (world_id, from_id) references entity (world_id, id) on delete cascade;
alter table relationship_interaction drop constraint relationship_interaction_world_id_toward_id_fkey;
alter table relationship_interaction add constraint relationship_interaction_world_id_toward_id_fkey foreign key (world_id, toward_id) references entity (world_id, id) on delete cascade;
alter table world_event drop constraint world_event_world_id_place_id_fkey;
alter table world_event add constraint world_event_world_id_place_id_fkey foreign key (world_id, place_id) references entity (world_id, id) on delete cascade;
alter table world_fact drop constraint world_fact_world_id_subject_id_fkey;
alter table world_fact add constraint world_fact_world_id_subject_id_fkey foreign key (world_id, subject_id) references entity (world_id, id) on delete cascade;
alter table world_fact drop constraint world_fact_world_id_says_id_fkey;
alter table world_fact add constraint world_fact_world_id_says_id_fkey foreign key (world_id, says_id) references entity (world_id, id) on delete cascade;
alter table world_fact drop constraint world_fact_world_id_object_id_fkey;
alter table world_fact add constraint world_fact_world_id_object_id_fkey foreign key (world_id, object_id) references entity (world_id, id) on delete cascade;
alter table world_knowledge drop constraint world_knowledge_world_id_who_id_fkey;
alter table world_knowledge add constraint world_knowledge_world_id_who_id_fkey foreign key (world_id, who_id) references entity (world_id, id) on delete cascade;
alter table world_knowledge drop constraint world_knowledge_world_id_other_id_fkey;
alter table world_knowledge add constraint world_knowledge_world_id_other_id_fkey foreign key (world_id, other_id) references entity (world_id, id) on delete cascade;

alter table reader_world drop constraint reader_world_parent_id_fkey;
alter table reader_world add constraint reader_world_parent_id_fkey foreign key (parent_id) references reader_world (id) on delete cascade;
alter table reader_world_operation drop constraint reader_world_operation_reader_world_id_fkey;
alter table reader_world_operation add constraint reader_world_operation_reader_world_id_fkey foreign key (reader_world_id) references reader_world (id) on delete cascade;
alter table reader_world_operation drop constraint reader_world_operation_story_id_fkey;
alter table reader_world_operation add constraint reader_world_operation_story_id_fkey foreign key (story_id) references story (id) on delete cascade;
alter table story drop constraint story_reader_world_id_fkey;
alter table story add constraint story_reader_world_id_fkey foreign key (reader_world_id) references reader_world (id) on delete cascade;
alter table story drop constraint story_read_world_id_fkey;
alter table story add constraint story_read_world_id_fkey foreign key (read_world_id) references reader_world (id) on delete cascade;
alter table story_plan_pool drop constraint story_plan_pool_reader_world_id_fkey;
alter table story_plan_pool add constraint story_plan_pool_reader_world_id_fkey foreign key (reader_world_id) references reader_world (id) on delete cascade;
alter table story_plan_pool drop constraint story_plan_pool_plan_world_id_fkey;
alter table story_plan_pool add constraint story_plan_pool_plan_world_id_fkey foreign key (plan_world_id) references reader_world (id) on delete cascade;

alter table author_story drop constraint author_story_story_id_fkey;
alter table author_story add constraint author_story_story_id_fkey foreign key (story_id) references story (id) on delete cascade;
alter table report drop constraint report_story_id_fkey;
alter table report add constraint report_story_id_fkey foreign key (story_id) references story (id) on delete cascade;
alter table story_act_plan drop constraint story_act_plan_story_id_fkey;
alter table story_act_plan add constraint story_act_plan_story_id_fkey foreign key (story_id) references story (id) on delete cascade;
alter table story_chapter drop constraint story_chapter_story_id_fkey;
alter table story_chapter add constraint story_chapter_story_id_fkey foreign key (story_id) references story (id) on delete cascade;
alter table story_fact_embedding drop constraint story_fact_embedding_story_id_fkey;
alter table story_fact_embedding add constraint story_fact_embedding_story_id_fkey foreign key (story_id) references story (id) on delete cascade;
alter table story_grade drop constraint story_grade_story_id_fkey;
alter table story_grade add constraint story_grade_story_id_fkey foreign key (story_id) references story (id) on delete cascade;
alter table story_operation drop constraint story_operation_story_id_fkey;
alter table story_operation add constraint story_operation_story_id_fkey foreign key (story_id) references story (id) on delete cascade;
alter table story_plan_pool drop constraint story_plan_pool_story_id_fkey;
alter table story_plan_pool add constraint story_plan_pool_story_id_fkey foreign key (story_id) references story (id) on delete cascade;
alter table author_story drop constraint author_story_pool_id_fkey;
alter table author_story add constraint author_story_pool_id_fkey foreign key (pool_id) references story_plan_pool (id) on delete cascade;

-- Operations remain append-only to callers; a world deletion may remove its log by FK cascade.
create or replace function operation_is_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'operation is append-only: % rejected', tg_op;
end;
$$;
