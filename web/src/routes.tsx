import { Redirect, Route, Switch } from 'wouter'
import { BalancesScreen } from './screens/balances/BalancesScreen'
import { AddExpenseScreen, EditExpenseScreen } from './screens/expense/ExpenseFormScreen'
import { ExpenseDetail } from './screens/expense/ExpenseDetail'
import { GroupHome } from './screens/group/GroupHome'
import { Home } from './screens/home/Home'
import { PaymentDetailScreen } from './screens/settle/PaymentDetailScreen'
import { SettleScreen } from './screens/settle/SettleScreen'

/** Each plan adds its routes above the fallback (contract route table). */
export function AppRoutes() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      {/* Plan 5's /groups/new goes above /groups/:id; Plan 3's /expenses/:id/edit above /expenses/:id. */}
      <Route path="/groups/:id/balances" component={BalancesScreen} />
      <Route path="/groups/:id/settle" component={SettleScreen} />
      <Route path="/groups/:id/expenses/new" component={AddExpenseScreen} />
      <Route path="/groups/:id" component={GroupHome} />
      <Route path="/expenses/:id/edit" component={EditExpenseScreen} />
      <Route path="/expenses/:id" component={ExpenseDetail} />
      <Route path="/payments/:id" component={PaymentDetailScreen} />
      <Route>
        <Redirect to="/" replace />
      </Route>
    </Switch>
  )
}
