import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {matchesSmartSearch,normalizeSearchText,smartMatcher,smartSearchSql} from './smart-search.mjs';

test('every word, in any order and column; capitals, dashes, brackets and accents do not count',()=>{
  assert.equal(normalizeSearchText('  SÁSTI—OB / 2ND  '),'sasti ob 2nd');
  assert.equal(matchesSmartSearch('mh01 aa','Registration MH-01-AA-1010'),true);
  const line={equipment:'Hydraulic Excavator',door:'EX-17',site:'Jayant OB'};
  assert.equal(matchesSmartSearch('jayant ex17',line),true);
  assert.equal(matchesSmartSearch('excavator (jayant)',line),true);
  assert.equal(matchesSmartSearch('jayant dozer',line),false);
  assert.equal(matchesSmartSearch('  ',line),true);
  assert.equal(matchesSmartSearch('vijaykumar','CMLL12','VIJAY KUMAR'),true);
  assert.equal(matchesSmartSearch('cmll-3228','CMLL3228'),true);
  assert.equal(matchesSmartSearch('x',null,undefined),false);
});
test('letters are never joined across two columns',()=>{
  assert.equal(matchesSmartSearch('31338','7879762313','381928349602'),false);
  assert.equal(matchesSmartSearch('2313 3819','7879762313','381928349602'),true);
});
test('Hindi words are found',()=>{
  assert.equal(matchesSmartSearch('सड़क ex17','सड़क EX-17'),true);
  assert.equal(matchesSmartSearch('सड़क','Excavator'),false);
});
test('one matcher for many lines',()=>{
  const find=smartMatcher('driver sasti');
  assert.deepEqual([['VOLVO DRIVER','Sasti OB'],['VOLVO DRIVER','Majri OB']].map(line=>find(line)),[true,false]);
});
test('the lists the server searches use the same rule',()=>{
  assert.match(smartSearchSql(['name'],'$3'),/\$3='' OR/);
  for(const file of ['employee-register-page.mjs','employee-master-register.mjs','service.mjs'])
    assert.match(readFileSync(new URL(file,import.meta.url),'utf8'),/(smart|register)SearchSql\(/,file);
});
