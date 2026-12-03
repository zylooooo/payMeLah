import { Redirect, Route, Switch } from 'wouter'
import { ActivityScreen } from './screens/activity/ActivityScreen'
import { Archived } from './screens/archived/Archived'
import { BalancesScreen } from './screens/balances/BalancesScreen'
import { AddExpenseScreen, EditExpenseScreen } from './screens/expense/ExpenseFormScreen'
import { ExpenseDetail } from './screens/expense/ExpenseDetail'
import { GroupHome } from './screens/group/GroupHome'
import { Home } from './screens/home/Home'
import { Profile } from './screens/profile/Profile'
import { PaymentDetailScreen } from './screens/settle/PaymentDetailScreen'
import { CreateGroupScreen } from './screens/settings/CreateGroupScreen'
import { JoinScreen } from './screens/settings/JoinScreen'
import { MembersScreen } from './screens/settings/MembersScreen'
import { SettingsScreen } from './screens/settings/SettingsScreen'
import { SettleScreen } from './screens/settle/SettleScreen'

/** Each plan adds its routes above the fallback (contract route table). */
export function AppRoutes() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      {/* /groups/new must stay above /groups/:id; /expenses/:id/edit above /expenses/:id. */}
      <Route path="/groups/new" component={CreateGroupScreen} />
      <Route path="/groups/:id/settings" component={SettingsScreen} />
      <Route path="/groups/:id/members" component={MembersScreen} />
      <Route path="/groups/:id/balances" component={BalancesScreen} />
      <Route path="/groups/:id/settle" component={SettleScreen} />
      <Route path="/groups/:id/expenses/new" component={AddExpenseScreen} />
      <Route path="/groups/:id" component={GroupHome} />
      <Route path="/join/:id" component={JoinScreen} />
      <Route path="/expenses/:id/edit" component={EditExpenseScreen} />
      <Route path="/expenses/:id" component={ExpenseDetail} />
      <Route path="/payments/:id" component={PaymentDetailScreen} />
      <Route path="/profile" component={Profile} />
      <Route path="/archived" component={Archived} />
      <Route path="/activity" component={ActivityScreen} />
      <Route>
        <Redirect to="/" replace />
      </Route>
    </Switch>
  )
}
