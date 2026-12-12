// When the 1 December rules apply (owner, 1 Dec 2026, "Pulse rules from 1 December", R8, confirmed by the owner the
// same day): from 1 December 2026, Shift A onward, by the card's duty date (its book date), never by when the card was
// uploaded, saved or edited.
// - The first card under the new rules is the 1 December 2026 Shift A card; every card dated 1 December or later
//   (Shift A, B, C, Day or Night) follows them.
// - A 30 November Shift C stays under the earlier rules, even where it continues past midnight into 1 December: its
//   duty date is 30 November.
// - A November card uploaded, saved or edited later stays under the earlier rules.
// - These rules prevent future errors only: they never change or rewrite a saved card or an earlier figure.
// One decision for every check and report that follows these rules: save, scan review, approval, posting, edits,
// sheet joins and the report calculations that changed with them.
export const NEW_RULES_FROM_BOOK_DATE='2026-12-01';
export const NEW_RULES_FROM_LABEL='1 December 2026, Shift A onward';
const ISO_DATE=/^\d{4}-\d{2}-\d{2}$/;
// true when a duty date (a card's bookDate, or 'YYYY-MM-DD') falls under the new rules.
export function newRulesApplyOn(date){
 const value=String(date??'').trim().slice(0,10);
 return ISO_DATE.test(value)&&value>=NEW_RULES_FROM_BOOK_DATE;
}
export function newRulesApply(card){
 return newRulesApplyOn(card?.bookDate);
}
