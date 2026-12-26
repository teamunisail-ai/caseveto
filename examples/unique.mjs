export default {
  name: 'unique',
  inputs: [[[3, 1, 3, 2]], [[1, 1, 2]], [[0, 1, 0]], [[2, 1, 2, 1]], [[]]],
  candidates: {
    firstSeen: list => [...new Set(list)],
    lastSeen: list => [...new Set(list.reverse())].reverse(),
    sorted: list => [...new Set(list)].sort((a, b) => a - b),
    onlySingles: list => list.filter(x => list.indexOf(x) === list.lastIndexOf(x))
  }
};
