alter table world add column address text;
create unique index world_address_key on world (address) where address is not null;
