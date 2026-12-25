export interface ReferenceRepo {
	readonly id: string;
	readonly prefix: string;
	readonly repository: string;
	readonly latestRef: string;
	readonly versionSourcePath: string;
	readonly packageVersionPath: ReadonlyArray<string>;
	readonly versionTagPrefix: string;
}

export const referenceRepos: ReadonlyArray<ReferenceRepo> = [
	{
		id: 'svelte-kit',
		prefix: '.repos/kit',
		repository: 'https://github.com/sveltejs/kit.git',
		latestRef: 'main',
		versionSourcePath: 'apps/site/package.json',
		packageVersionPath: ['devDependencies', '@sveltejs/kit'],
		versionTagPrefix: '@sveltejs/kit@'
	}
];
