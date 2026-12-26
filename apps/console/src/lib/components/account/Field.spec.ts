import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Field from './Field.svelte';

describe('Field', () => {
	it('renders an empty HTML value when defaultValue is omitted', () => {
		const { body } = render(Field, {
			props: { name: 'code', label: 'Code' }
		});
		expect(body).toContain('value=""');
		expect(body).not.toContain('defaultvalue');
		expect(body).not.toContain('undefined');
	});

	it('renders defaultValue as the initial HTML value attribute', () => {
		const { body } = render(Field, {
			props: { name: 'name', label: 'Name', defaultValue: 'Owner' }
		});
		expect(body).toContain('value="Owner"');
		expect(body).not.toContain('defaultvalue');
	});
});
