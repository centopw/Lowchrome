import { div } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';

const PALETTE = ['#112233'];

export const row = (t, item, el) => v_flex().rounded(6).bg('#1a2b3c').border_color('#00000000').text_color(t.muted)
  .child(h_flex().h(28).rounded(3).child(div().text_size(11).child(item.name)))
  .child(h_flex().h(28).child(div().truncate().child(item.name)))
  .child(h_flex().h('28px').truncate().child(div().child(`${item.step} left`)))
  .child(h_flex().h(28).child(div().flex_none().child(item.name)))
  .child(h_flex().h(28).child(div().flex_none().w(80).child(item.name)))
  .child(h_flex().h(28).when(item.open, (box) => box.child(`${item.count} open`)))
  .child(h_flex().h(28).child('Save').tooltip(item.name))
  .child(v_flex().h(200).overflow_y_scroll().child(item.detail))
  .child(v_flex().min_h(28).child(item.detail));
