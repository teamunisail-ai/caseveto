// All six versions agree on basic slugs. Which edge cases should the API promise?
const candidates = {};
for (const [style, separator, lower] of [
  ['kebab', '-', true], ['snake', '_', true], ['preserve-case', '-', false]
]) {
  for (const fold of [false, true]) {
    candidates[style + (fold ? '-fold' : '-unicode')] = text => {
      if (lower) text = text.toLowerCase();
      if (fold) text = text.normalize('NFD').replace(/\p{M}/gu, '');
      return text.trim().split(/[\s_-]+/u).join(separator);
    };
  }
}
export default {
  playground: true,
  name: 'slugify',
  inputs: [['Hello World'], ['café'], ['Hello'], ['two words'], ['  clean  '], [''], ['x--y'], ['naïve']],
  candidates
};
