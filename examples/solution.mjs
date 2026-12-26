// Example target for the generated Node tests.
export default text => text.trim().toLowerCase().split(/[\s_-]+/u).join('-');
