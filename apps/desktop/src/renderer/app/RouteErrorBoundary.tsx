import { TriangleAlert } from "lucide-react";
import { Component, type PropsWithChildren } from "react";
import { Button } from "../components/Button";
import { EmptyState } from "../components/EmptyState";

export class RouteErrorBoundary extends Component<
  PropsWithChildren,
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <EmptyState
        icon={TriangleAlert}
        title="当前页面加载失败"
        description="可以重试，或通过顶部导航打开其他页面。"
        actions={
          <Button onClick={() => this.setState({ failed: false })}>重试</Button>
        }
        className="h-full"
      />
    );
  }
}
