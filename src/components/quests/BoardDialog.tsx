/** The board form in a dialog, for a new board or a stored one without leaving the page */
import Dialog from '../base/Dialog';
import '../../i18n/parts/base';
import '../../i18n/parts/quests';
import BoardForm, { type BoardFormProps } from './BoardForm';

export default function BoardDialog(props: BoardFormProps) {
  const b = props.dictionary.quests.boards;
  return (
    <Dialog open onClose={props.onCancel} title={props.initial.board ? b.editBoardTitle : b.newBoardTitle} closeLabel={props.dictionary.ui.close}>
      <BoardForm key={props.initial.board?.id ?? 'new'} {...props} />
    </Dialog>
  );
}
