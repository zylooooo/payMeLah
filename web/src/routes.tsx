import { Redirect, Route, Switch } from 'wouter'
import { AddExpenseScreen, EditExpenseScreen } from './screens/expense/ExpenseFormScreen'
import { ExpenseDetail } from './screens/expense/ExpenseDetail'
import { GroupHome } from './screens/group/GroupHome'
import { Home } from './screens/home/Home'

/** Each plan adds its routes above the fallback (contract route table). */
export function AppRoutes() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      {/* Plan 5's /groups/new goes above /groups/:id; Plan 3's /expenses/:id/edit above /expenses/:id. */}
      {/* Bot messages already link g<id>_bal; until Plan 4 replaces this, land on the group, not Home. */}
      <Route path="/groups/:id/balances">{(p) => <Redirect to={`/groups/${p.id}`} replace />}</Route>
      <Route path="/groups/:id/expenses/new" component={AddExpenseScreen} />
      <Route path="/groups/:id" component={GroupHome} />
      <Route path="/expenses/:id/edit" component={EditExpenseScreen} />
      <Route path="/expenses/:id" component={ExpenseDetail} />
      <Route>
        <Redirect to="/" replace />
      </Route>
    </Switch>
  )
}
