// Jumps to any project. Projects sit under their groups' names, sorted as on the Projects page, and a search narrows them.
import { ActionIcon, Combobox, ScrollArea, useCombobox } from '@mantine/core';
import { IconCheck, IconSelector } from '@tabler/icons-react';
import { useState } from 'react';
import { byName } from './format.js';

export function ProjectSwitcher({ list, current }) {
  const [search, setSearch] = useState('');
  const combobox = useCombobox({
    onDropdownOpen: () => combobox.focusSearchInput(),
    onDropdownClose: () => {
      combobox.resetSelectedOption();
      setSearch('');
    },
  });
  if (list.reduce((n, g) => n + g.projects.length, 0) < 2) return null;

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (...texts) => words.every((w) => texts.some((t) => t.toLowerCase().includes(w)));
  const groups = [...list]
    .sort(byName)
    .map((g) => ({ ...g, projects: [...g.projects].sort(byName).filter((p) => matches(p.name, g.name)) }))
    .filter((g) => g.projects.length);

  return (
    <Combobox
      store={combobox}
      width={320}
      position="bottom-start"
      withinPortal
      onOptionSubmit={(value) => {
        combobox.closeDropdown();
        if (value !== current) location.hash = `#/p/${value}`;
      }}
    >
      <Combobox.Target withAriaAttributes={false}>
        <ActionIcon variant="subtle" color="gray" aria-label="Switch project" data-project-switch onClick={() => combobox.toggleDropdown()}>
          <IconSelector size={18} />
        </ActionIcon>
      </Combobox.Target>
      <Combobox.Dropdown>
        <Combobox.Search
          value={search}
          placeholder="Search projects"
          aria-label="Search projects"
          data-search-box
          onChange={(e) => {
            setSearch(e.currentTarget.value);
            combobox.selectFirstOption();
          }}
        />
        <Combobox.Options>
          <ScrollArea.Autosize mah={360} type="scroll">
            {groups.length ? (
              groups.map((g) => (
                <Combobox.Group key={g.id} label={g.name}>
                  {g.projects.map((p) => {
                    const value = `${g.id}/${p.id}`;
                    return (
                      <Combobox.Option key={value} value={value} active={value === current} data-switch-to={value}>
                        <span className="switch-option">
                          {p.name}
                          {value === current ? <IconCheck size={14} /> : null}
                        </span>
                      </Combobox.Option>
                    );
                  })}
                </Combobox.Group>
              ))
            ) : (
              <Combobox.Empty>No projects match.</Combobox.Empty>
            )}
          </ScrollArea.Autosize>
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}
