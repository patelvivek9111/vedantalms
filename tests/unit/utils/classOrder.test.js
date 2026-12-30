const { compareClasses } = require('../../../utils/classOrder');

it('lists classes in school order', () => {
  expect(['10', 'UKG', '2', 'Nursery', '1', 'LKG', '12'].sort(compareClasses)).toEqual(['Nursery', 'LKG', 'UKG', '1', '2', '10', '12']);
  expect(['6-B', '10-A', 'LKG-A', '6-A', 'Nursery-A'].sort(compareClasses)).toEqual(['Nursery-A', 'LKG-A', '6-A', '6-B', '10-A']);
});
